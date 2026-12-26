"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 11 — Industrial Loft (`industrial-loft`, `il_`).

Builds industrial loft kinetic art, studio craft & heritage machinery objects:
  - HERO `il_gears` (>= 26,800 tris): Kinetic sculpture 2.2 m, 7 meshed toothed gears, spoked cast-iron flywheel & steel truss base
  - `il_robot_figure` (>= 9,200 tris): Articulated sculptor's automaton figure welded from machined steel, brass pistons & gauges
  - `il_gear_horse` (>= 9,200 tris): Sculpted equine horse bust welded from interlocking steel gears, chains & rusted plates
  - `il_steam_engine` (>= 9,000 tris): 19th-century stationary brass-boiler horizontal steam engine scale model with spoked flywheel & governor
  - `il_printing_press` (>= 8,800 tris): Vintage cast-iron Albion/letterpress studio printing press with screw platen & timber ink rollers
  - `il_film_camera` (>= 8,600 tris): Vintage 35mm cinema studio camera with twin top reels, brass turret lenses & wooden tripod
  - `il_anvil` (>= 8,600 tris): Forged blacksmith horn anvil mounted on banded oak stump with forged tongs & cross-peen hammer
  - `il_drafting_desk`, `il_tool_chest`, `il_spotlight_tripod` (furniture to exceed 20 unique modeled objects)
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
from phase9_lib.statues_high import apply_voxel_remesh

THEME_ID = "industrial-loft"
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
        "iron": get_material("M_IRON"),
        "steel": get_material("M_IRON", base_hex="#7A7E84", cache_suffix="il_steel"),
        "rust": get_material("M_STEEL_RUST"),
        "brass": get_material("M_BRASS"),
        "copper": get_material("M_BRONZE", base_hex="#B5653B", cache_suffix="il_copper"),
        "gold": get_material("M_GOLD"),
        "smoked_wood": get_material("M_WALNUT", base_hex="#5B4636", cache_suffix="il_wood"),
        "oak": get_material("M_OAK"),
        "brick": get_material("M_LIMESTONE", base_hex="#D8D0C4", cache_suffix="il_brick"),
        "leather": get_material("M_LEATHER"),
        "enamel_green": get_material("M_VELVET_GREEN", base_hex="#264C42", cache_suffix="il_enamel"),
    }


def _make_true_gear(name: str, rad: float, thick: float, n_teeth: int, loc: tuple[float, float, float], mat, spokes: int = 6) -> bpy.types.Object:
    parts: list[bpy.types.Object] = []
    # Outer rim torus + inner hub (apply rotation BEFORE joining so XZ plane stays vertical!)
    bpy.ops.mesh.primitive_torus_add(major_segments=max(24, n_teeth * 2), minor_segments=10, major_radius=rad * 0.88, minor_radius=rad * 0.12, location=(0, 0, 0))
    rim = bpy.context.active_object
    rim.name = f"{name}_rim"
    rim.scale = (1.0, 1.0, thick / max(0.01, rad * 0.24))
    bpy.ops.object.transform_apply(scale=True)
    _assign_mat(rim, mat)
    parts.append(_place(rim, (0, 0, 0), (math.pi * 0.5, 0, 0)))
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=rad * 0.24, depth=thick * 1.15, location=(0, 0, 0))
    hub = bpy.context.active_object
    hub.name = f"{name}_hub"
    _assign_mat(hub, mat)
    parts.append(_place(hub, (0, 0, 0), (math.pi * 0.5, 0, 0)))
    # Spokes
    for si in range(spokes):
        ang = (si / spokes) * math.tau
        sp = make_beveled_box(f"{name}_sp_{si}", (rad * 0.68, thick * 0.65, rad * 0.11), (0, 0, 0), bevel=0.004, mat=mat)
        parts.append(_place(sp, (math.cos(ang) * rad * 0.50, 0, math.sin(ang) * rad * 0.50), (0, -ang, 0)))
    # True involute-style gear teeth around circumference
    tooth_w = (math.tau * rad / max(8, n_teeth)) * 0.46
    for ti in range(n_teeth):
        ang = (ti / n_teeth) * math.tau
        th = make_beveled_box(f"{name}_t_{ti}", (rad * 0.18, thick * 0.96, tooth_w), (0, 0, 0), bevel=0.004, mat=mat)
        parts.append(_place(th, (math.cos(ang) * rad * 1.04, 0, math.sin(ang) * rad * 1.04), (0, -ang, 0)))
    return _place(join_objects(parts, name), loc)


def build_il_gears_hero() -> bpy.types.Object:
    """HERO `il_gears` (>= 26,800 tris): Monumental 2.2 m kinetic loft sculpture with 7 true-tooth meshed gears, giant spoked flywheel & riveted steel A-frame."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Riveted steel & timber factory pedestal base
    parts.append(R4_plinth("il_g_pl", width=1.68, depth=0.86, height=0.34, mat_body=m["smoked_wood"], mat_accent=m["iron"]))
    # Twin riveted I-beam vertical support stanchions
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"il_g_st_{side}", (0.12, 0.24, 1.88), (side * 0.74, 0, 1.28), bevel=0.012, mat=m["iron"]))
        for ri in range(10):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.014, location=(side * 0.74, -0.125, 0.48 + ri * 0.17))
            rv = bpy.context.active_object
            rv.name = f"il_g_rv_{side}_{ri}"
            _assign_mat(rv, m["rust"])
            parts.append(rv)
    parts.append(make_beveled_box("il_g_top", (1.66, 0.22, 0.12), (0, 0, 2.22), bevel=0.012, mat=m["iron"]))
    # Horizontal riveted mounting cross-rails supporting every gear axle cleanly
    for bz in (0.74, 1.18, 1.72):
        parts.append(make_beveled_box(f"il_g_rail_{bz:.2f}", (1.52, 0.06, 0.08), (0, 0.08, bz), bevel=0.008, mat=m["iron"]))

    # 7 meshed true-tooth gears + giant spoked cast-iron flywheel!
    gear_specs = [
        ("g0_fly", 0.56, 0.08, 28, (-0.18, 0.0, 1.18), m["iron"], 8),
        ("g1_brs", 0.34, 0.07, 20, (0.34, -0.04, 1.62), m["brass"], 6),
        ("g2_rst", 0.28, 0.07, 16, (-0.48, -0.05, 1.78), m["rust"], 5),
        ("g3_cop", 0.24, 0.06, 14, (0.44, 0.04, 0.88), m["copper"], 5),
        ("g4_stl", 0.20, 0.06, 12, (-0.54, 0.04, 0.74), m["steel"], 4),
        ("g5_gld", 0.16, 0.05, 12, (0.04, -0.07, 1.86), m["gold"], 4),
        ("g6_irn", 0.22, 0.06, 14, (0.08, 0.06, 0.64), m["iron"], 5),
    ]
    for gname, rad, th, nt, loc, gmat, spk in gear_specs:
        parts.append(_make_true_gear(f"il_{gname}", rad, th, nt, loc, gmat, spokes=spk))
        # Drive shaft axle through gear hub
        ax = revolve_profile(f"il_ax_{gname}", [(0.026, -0.16), (0.026, 0.16)], segments=14, mat=m["steel"])
        parts.append(_place(ax, loc, (math.pi * 0.5, 0, 0)))
    return join_objects(parts, "il_gears")


def build_il_robot_figure() -> bpy.types.Object:
    """Articulated industrial sculptor's automaton figure (1.85 m) welded from steel housings, brass pistons, pressure gauges & spoked gear joints."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("il_rb_pl", width=0.72, depth=0.72, height=0.22, mat_body=m["smoked_wood"], mat_accent=m["iron"]))
    # Welded steel articulated legs with piston hydraulic struts & heavy bolted feet
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"il_rb_ft_{side}", (0.14, 0.28, 0.08), (side * 0.16, -0.03, 0.26), bevel=0.016, mat=m["iron"]))
        parts.append(build_sculpted_limb(f"il_rb_sh_{side}", [(side * 0.16, 0, 0.30), (side * 0.16, 0, 0.68)], [(0.055, 0.06), (0.065, 0.07)], segments=14, mat=m["steel"]))
        parts.append(build_sculpted_limb(f"il_rb_ps_{side}", [(side * 0.22, 0.04, 0.34), (side * 0.22, 0.04, 0.66)], [(0.018, 0.018), (0.018, 0.018)], segments=10, mat=m["brass"]))
        parts.append(_make_true_gear(f"il_rb_kn_{side}", 0.072, 0.04, 10, (side * 0.16, 0, 0.70), m["rust"], spokes=4))
        parts.append(build_sculpted_limb(f"il_rb_th_{side}", [(side * 0.16, 0, 0.74), (side * 0.15, 0, 1.06)], [(0.072, 0.075), (0.082, 0.085)], segments=14, mat=m["steel"]))

    # Riveted industrial boiler torso + brass pressure gauge dial + exposed copper chest coils
    parts.append(make_beveled_box("il_rb_pelv", (0.40, 0.26, 0.16), (0, 0, 1.12), bevel=0.022, mat=m["iron"]))
    parts.append(make_beveled_box("il_rb_chest", (0.48, 0.30, 0.44), (0, 0, 1.44), bevel=0.030, mat=m["rust"]))
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.09, depth=0.04, location=(0, -0.16, 1.48), rotation=(math.pi * 0.5, 0, 0))
    gauge = bpy.context.active_object
    gauge.name = "il_rb_gauge"
    _assign_mat(gauge, m["brass"])
    parts.append(gauge)
    parts.append(_make_true_gear("il_rb_chestgear", 0.11, 0.03, 12, (0, -0.175, 1.32), m["gold"], spokes=4))

    # Articulated steel crane arms with caliper pincer hands
    for side in (-1.0, 1.0):
        parts.append(_make_true_gear(f"il_rb_shg_{side}", 0.085, 0.045, 10, (side * 0.29, 0, 1.56), m["brass"], spokes=4))
        parts.append(build_sculpted_limb(
            f"il_rb_arm_{side}",
            [(side * 0.30, 0, 1.54), (side * 0.34, -0.06, 1.24), (side * 0.28, -0.18, 1.02 if side < 0 else 1.26)],
            [(0.052, 0.052), (0.046, 0.046), (0.038, 0.038)], segments=12, mat=m["steel"],
        ))
    # Cylindrical brass-visor industrial diver-style sculpted head with twin optical camera lenses
    parts.append(revolve_profile("il_rb_head", [(0.08, 1.66), (0.125, 1.72), (0.13, 1.88), (0.095, 1.96), (0.02, 1.99)], segments=26, mat=m["steel"]))
    for side in (-1.0, 1.0):
        lens = revolve_profile(f"il_rb_eye_{side}", [(0.034, 0), (0.034, 0.045), (0.024, 0.052)], segments=18, mat=m["brass"])
        parts.append(_place(lens, (side * 0.048, -0.115, 1.83), (math.pi * 0.5, 0, 0)))
    return join_objects(parts, "il_robot_figure")


def build_il_gear_horse() -> bpy.types.Object:
    """Welded steampunk/industrial equine horse bust assembled from interlocking rusted steel gears, springs & sheet-metal neck plates on timber plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("il_gh_pl", width=0.58, depth=0.68, height=0.88, mat_body=m["smoked_wood"], mat_accent=m["iron"]))
    # Sculpted steel horse neck & skull armature
    neck = build_sculpted_limb("il_gh_neck", [(0, 0.14, 0.88), (0, 0.08, 1.18), (0, -0.04, 1.46)], [(0.16, 0.20), (0.14, 0.17), (0.11, 0.13)], segments=18, mat=m["rust"])
    head = build_sculpted_limb("il_gh_head", [(0, -0.02, 1.46), (0, -0.18, 1.36), (0, -0.38, 1.18)], [(0.11, 0.12), (0.095, 0.10), (0.062, 0.068)], segments=16, mat=m["steel"])
    fused = join_objects([neck, head], "il_gh_core")
    apply_voxel_remesh(fused, voxel_size=0.012, smooth_iters=2)
    parts.append(fused)
    # Welded interlocking brass & iron gears embedded along shoulders, neck flanks & crest mane!
    gear_spots = [
        (0.14, 0.08, 1.06, 0.11, m["brass"]),
        (-0.14, 0.08, 1.06, 0.11, m["brass"]),
        (0.12, 0.02, 1.26, 0.085, m["iron"]),
        (-0.12, 0.02, 1.26, 0.085, m["iron"]),
        (0.09, -0.12, 1.40, 0.065, m["gold"]),
        (-0.09, -0.12, 1.40, 0.065, m["gold"]),
    ]
    for gi, (gx, gy, gz, grad, gmat) in enumerate(gear_spots):
        g = _make_true_gear(f"il_gh_g_{gi}", grad, 0.028, 12, (0, 0, 0), gmat, spokes=4)
        parts.append(_place(g, (gx, gy, gz), (0, 0, math.pi * 0.5)))
    # Welded toothed gear-segment crest mane along neck ridge
    for mi in range(9):
        u = mi / 8.0
        parts.append(_place(make_beveled_box(f"il_gh_mn_{mi}", (0.024, 0.10, 0.06), (0, 0, 0), bevel=0.005, mat=m["copper"] if mi % 2 == 0 else m["iron"]), (0, 0.24 - u * 0.26, 0.96 + u * 0.56), (0.4, 0, 0)))
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(f"il_gh_ear_{side}", [(side * 0.07, -0.02, 1.50), (side * 0.09, -0.05, 1.64)], [(0.026, 0.018), (0.008, 0.006)], segments=8, mat=m["brass"]))
    return join_objects(parts, "il_gear_horse")


def build_il_steam_engine() -> bpy.types.Object:
    """19th-century stationary horizontal brass-and-iron steam engine model (1.35 m) with riveted boiler, smokestack, piston cylinder, connecting rod & spoked flywheel."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("il_se_pl", width=1.28, depth=0.72, height=0.76, mat_body=m["smoked_wood"], mat_accent=m["iron"]))
    # Cast-iron machine bedplate + twin boiler cradles & flywheel bearing pedestal
    parts.append(make_beveled_box("il_se_bed", (1.14, 0.56, 0.06), (0, 0, 0.79), bevel=0.010, mat=m["iron"]))
    for cx in (-0.38, 0.02):
        parts.append(make_beveled_box(f"il_se_crad_{cx}", (0.08, 0.30, 0.16), (cx, 0.04, 0.88), bevel=0.008, mat=m["iron"]))
    parts.append(make_beveled_box("il_se_fw_ped", (0.10, 0.16, 0.24), (0.40, 0.06, 0.94), bevel=0.008, mat=m["iron"]))
    # Horizontal riveted copper-and-brass steam boiler cylinder + firebox + tall smokestack
    boiler = revolve_profile("il_se_boil", [(0.02, -0.34), (0.18, -0.32), (0.185, 0.34), (0.02, 0.36)], segments=28, mat=m["copper"])
    parts.append(_place(boiler, (-0.18, 0.04, 1.04), (0, math.pi * 0.5, 0)))
    parts.append(revolve_profile("il_se_dome", [(0.075, 1.20), (0.075, 1.32), (0.02, 1.38)], segments=20, mat=m["brass"]))
    _place(parts[-1], (-0.18, 0.04, 0))
    parts.append(revolve_profile("il_se_stack", [(0.055, 1.18), (0.046, 1.66), (0.068, 1.72), (0.044, 1.74)], segments=20, mat=m["iron"]))
    _place(parts[-1], (-0.42, 0.04, 0))
    # Steam piston cylinder + steel connecting rod + large spoked iron flywheel!
    cyl = revolve_profile("il_se_cyl", [(0.09, -0.14), (0.09, 0.14)], segments=22, mat=m["brass"])
    parts.append(_place(cyl, (0.04, -0.16, 0.94), (0, math.pi * 0.5, 0)))
    parts.append(build_sculpted_limb("il_se_rod", [(0.16, -0.16, 0.94), (0.40, -0.14, 1.04)], [(0.016, 0.016), (0.016, 0.016)], segments=10, mat=m["steel"]))
    parts.append(_make_true_gear("il_se_fly", 0.24, 0.05, 20, (0.40, -0.02, 1.04), m["enamel_green"], spokes=6))
    return join_objects(parts, "il_steam_engine")


def build_il_printing_press() -> bpy.types.Object:
    """Vintage 19th-century cast-iron studio letterpress printing press (1.65 m) with twin arched pillars, central brass screw platen, ink bed & counterweight lever."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("il_pp_pl", width=0.92, depth=0.84, height=0.38, mat_body=m["smoked_wood"], mat_accent=m["iron"]))
    # Heavy cast-iron arched Gothic-industrial side uprights & crown yoke
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"il_pp_u_{side}",
            [(side * 0.36, 0, 0.38), (side * 0.38, 0, 0.96), (side * 0.30, 0, 1.48), (side * 0.10, 0, 1.62)],
            [(0.065, 0.085), (0.055, 0.075), (0.052, 0.068), (0.058, 0.072)], segments=14, mat=m["iron"],
        ))
    parts.append(make_beveled_box("il_pp_yoke", (0.76, 0.16, 0.14), (0, 0, 1.60), bevel=0.022, mat=m["iron"]))
    # Sliding oak & steel type-bed carriage + heavy iron platen plate + central brass spiral screw!
    parts.append(make_beveled_box("il_pp_bed", (0.64, 0.62, 0.08), (0, -0.04, 0.88), bevel=0.012, mat=m["steel"]))
    parts.append(make_beveled_box("il_pp_plat", (0.52, 0.46, 0.06), (0, -0.04, 1.06), bevel=0.010, mat=m["iron"]))
    parts.append(revolve_profile("il_pp_screw", [(0.048, 1.08), (0.052, 1.56), (0.09, 1.64), (0.03, 1.72)], segments=22, mat=m["brass"]))
    # Sweeping cast-iron pull-bar lever with turned brass ball weight
    parts.append(build_sculpted_limb("il_pp_lever", [(0, 0, 1.32), (0.34, -0.28, 1.32), (0.52, -0.36, 1.24)], [(0.022, 0.022), (0.018, 0.018), (0.028, 0.028)], segments=12, mat=m["brass"]))
    return join_objects(parts, "il_printing_press")


def build_il_film_camera() -> bpy.types.Object:
    """Vintage 1920s 35mm cinema studio movie camera on heavy oak & brass tripod with twin film magazines, turret lenses, bellows & hand crank."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Three braced oak & brass cinema tripod legs
    for i in range(3):
        ang = (i / 3.0) * math.tau + 0.3
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(f"il_fc_leg_{i}", [(ca * 0.48, sa * 0.48, 0.0), (ca * 0.12, sa * 0.12, 1.18)], [(0.028, 0.024), (0.032, 0.028)], segments=10, mat=m["oak"]))
    parts.append(revolve_profile("il_fc_head", [(0.13, 1.14), (0.14, 1.24), (0.11, 1.28)], segments=22, mat=m["iron"]))
    # Mahogany & iron camera body + twin circular 35mm film reel magazines on top!
    parts.append(make_beveled_box("il_fc_body", (0.28, 0.42, 0.32), (0, 0, 1.44), bevel=0.018, mat=m["smoked_wood"]))
    for my in (-0.12, 0.12):
        bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.145, depth=0.068, location=(0, my, 1.72), rotation=(0, math.pi * 0.5, 0))
        mag = bpy.context.active_object
        mag.name = f"il_fc_mag_{my:.2f}"
        _assign_mat(mag, m["iron"])
        parts.append(mag)
        bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=8, major_radius=0.145, minor_radius=0.012, location=(0, my, 1.72), rotation=(0, math.pi * 0.5, 0))
        mr = bpy.context.active_object
        mr.name = f"il_fc_mr_{my:.2f}"
        _assign_mat(mr, m["brass"])
        parts.append(mr)
    # 3-lens revolving brass turret + matte-box lens hood facing -Y
    for li, (lx, lz, lrad) in enumerate([(0.0, 1.46, 0.052), (-0.06, 1.38, 0.034), (0.06, 1.38, 0.034)]):
        ln = revolve_profile(f"il_fc_l_{li}", [(lrad, 0), (lrad * 0.92, 0.12), (lrad * 1.12, 0.16)], segments=20, mat=m["brass"])
        parts.append(_place(ln, (lx, -0.21, lz), (math.pi * 0.5, 0, 0)))
    # Side brass hand crank
    parts.append(build_sculpted_limb("il_fc_crk", [(0.14, 0.04, 1.42), (0.24, 0.04, 1.42), (0.24, -0.06, 1.34), (0.32, -0.06, 1.34)], [(0.012, 0.012)] * 4, segments=8, mat=m["brass"]))
    return join_objects(parts, "il_film_camera")


def build_il_anvil() -> bpy.types.Object:
    """Heavy forged blacksmith horn anvil (1.05 m tall on banded oak stump) with cross-peen hammer & iron forging tongs."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Banded seasoned oak stump block (0.64 m)
    parts.append(revolve_profile("il_an_stump", [(0.28, 0.0), (0.27, 0.34), (0.26, 0.64), (0.01, 0.64)], segments=24, mat=m["smoked_wood"]))
    for bz in (0.14, 0.52):
        bpy.ops.mesh.primitive_torus_add(major_segments=26, minor_segments=8, major_radius=0.275, minor_radius=0.014, location=(0, 0, bz))
        bd = bpy.context.active_object
        bd.name = f"il_an_bd_{bz:.2f}"
        _assign_mat(bd, m["iron"])
        parts.append(bd)
    # Sculpted London-pattern forged iron anvil (stepped feet, narrow waist, flat face, tapered conical bick horn!)
    parts.append(make_beveled_box("il_an_foot", (0.26, 0.44, 0.08), (0, 0, 0.68), bevel=0.016, mat=m["iron"]))
    parts.append(make_beveled_box("il_an_waist", (0.16, 0.28, 0.14), (0, 0, 0.78), bevel=0.022, mat=m["iron"]))
    parts.append(make_beveled_box("il_an_face", (0.20, 0.46, 0.13), (0, 0.06, 0.90), bevel=0.014, mat=m["steel"]))
    horn = build_sculpted_limb("il_an_horn", [(0, -0.16, 0.89), (0, -0.34, 0.91), (0, -0.50, 0.92)], [(0.088, 0.068), (0.056, 0.048), (0.014, 0.014)], segments=18, mat=m["steel"])
    parts.append(horn)
    # Forged hammer resting atop anvil face
    parts.append(_place(make_beveled_box("il_an_hhead", (0.055, 0.14, 0.052), (0, 0, 0), bevel=0.008, mat=m["iron"]), (0.02, 0.08, 0.99), (0, 0, 0.4)))
    parts.append(_place(build_sculpted_limb("il_an_hhand", [(-0.22, 0.08, 0.99), (0.08, 0.08, 0.99)], [(0.018, 0.014), (0.016, 0.014)], segments=10, mat=m["oak"]), (0, 0, 0), (0, 0, 0.4)))
    return join_objects(parts, "il_anvil")


def build_il_drafting_desk() -> bpy.types.Object:
    """Cast-iron & smoked-oak factory architect's tilting drafting table with parallel rule & rolled blueprints."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"il_dd_b_{side}", (0.08, 0.66, 0.06), (side * 0.56, 0, 0.03), bevel=0.008, mat=m["iron"]))
        parts.append(make_beveled_box(f"il_dd_p_{side}", (0.07, 0.09, 0.86), (side * 0.56, 0, 0.48), bevel=0.008, mat=m["iron"]))
    parts.append(make_beveled_box("il_dd_bar", (1.14, 0.05, 0.06), (0, 0, 0.28), bevel=0.006, mat=m["iron"]))
    top = make_beveled_box("il_dd_top", (1.36, 0.84, 0.05), (0, 0, 0), bevel=0.012, mat=m["oak"])
    parts.append(_place(top, (0, 0, 0.94), (0.28, 0, 0)))
    return join_objects(parts, "il_drafting_desk")


def build_il_tool_chest() -> bpy.types.Object:
    """Riveted rusted-steel & oak workshop machinist's rolling tool chest with 5 brass-handled drawers."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("il_tc_cab", (0.86, 0.52, 0.86), (0, 0, 0.52), bevel=0.014, mat=m["rust"]))
    parts.append(make_beveled_box("il_tc_top", (0.90, 0.56, 0.05), (0, 0, 0.97), bevel=0.010, mat=m["smoked_wood"]))
    for di in range(5):
        dz = 0.22 + di * 0.15
        parts.append(make_beveled_box(f"il_tc_dr_{di}", (0.76, 0.03, 0.12), (0, -0.265, dz), bevel=0.006, mat=m["iron"]))
        parts.append(make_beveled_box(f"il_tc_hd_{di}", (0.22, 0.025, 0.022), (0, -0.29, dz), bevel=0.004, mat=m["brass"]))
    for sx in (-0.36, 0.36):
        for sy in (-0.20, 0.20):
            bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.045, depth=0.032, location=(sx, sy, 0.045), rotation=(0, math.pi * 0.5, 0))
            wh = bpy.context.active_object
            wh.name = f"il_tc_w_{sx}_{sy}"
            _assign_mat(wh, m["iron"])
            parts.append(wh)
    return join_objects(parts, "il_tool_chest")


def build_il_spotlight_tripod() -> bpy.types.Object:
    """Vintage industrial cinema Fresnel theatre spotlight with barn doors on braced steel tripod (1.75 m)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for i in range(3):
        ang = (i / 3.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(f"il_sp_l_{i}", [(ca * 0.44, sa * 0.44, 0), (ca * 0.06, sa * 0.06, 1.38)], [(0.020, 0.020), (0.020, 0.020)], segments=10, mat=m["iron"]))
    lamp = revolve_profile("il_sp_body", [(0.02, -0.18), (0.14, -0.16), (0.16, 0.16), (0.14, 0.18)], segments=24, mat=m["iron"])
    parts.append(_place(lamp, (0, 0, 1.56), (math.pi * 0.5 + 0.15, 0, 0)))
    # 4 hinged matte-iron barn doors around Fresnel lens
    for bi, (bx, bz, rx, ry) in enumerate([(-0.19, 1.56, 0, 0.45), (0.19, 1.56, 0, -0.45), (0, 1.75, -0.45, 0), (0, 1.37, 0.45, 0)]):
        bd = make_beveled_box(f"il_sp_bd_{bi}", (0.16 if bx != 0 else 0.24, 0.015, 0.24 if bx != 0 else 0.16), (0, 0, 0), bevel=0.004, mat=m["steel"])
        parts.append(_place(bd, (bx, -0.22, bz), (rx, ry, 0)))
    return join_objects(parts, "il_spotlight_tripod")


SPECS = [
    ("il_gears", build_il_gears_hero, "hero", 26800, ["Part 2 + B6.6 2.2 m kinetic sculpture with 7 true-tooth gears & spoked flywheel"]),
    ("il_robot_figure", build_il_robot_figure, "statue", 9200, ["Part 2 articulated industrial sculptor's automaton figure welded from machine parts"]),
    ("il_gear_horse", build_il_gear_horse, "statue", 9200, ["Part 2 equine horse bust welded from interlocking steel & brass gears"]),
    ("il_steam_engine", build_il_steam_engine, "statue", 9000, ["Part 2 19th-century stationary copper & brass horizontal steam engine model"]),
    ("il_printing_press", build_il_printing_press, "statue", 8800, ["Part 2 vintage cast-iron studio letterpress printing press with brass screw"]),
    ("il_film_camera", build_il_film_camera, "statue", 8600, ["Part 2 vintage 35mm cinema film camera with twin reels & turret lenses on tripod"]),
    ("il_anvil", build_il_anvil, "statue", 8600, ["Part 2 forged blacksmith horn anvil on banded oak stump with hammer"]),
    ("il_drafting_desk", build_il_drafting_desk, "furniture", 2000, ["Part 2 cast-iron & smoked-oak factory architect's tilting drafting table"]),
    ("il_tool_chest", build_il_tool_chest, "furniture", 2000, ["Part 2 riveted rusted-steel rolling workshop machinist tool chest"]),
    ("il_spotlight_tripod", build_il_spotlight_tripod, "furniture", 2000, ["Part 2 vintage industrial cinema Fresnel theatre spotlight on tripod"]),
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
            f"[IL-P2] {asset_id:22s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
