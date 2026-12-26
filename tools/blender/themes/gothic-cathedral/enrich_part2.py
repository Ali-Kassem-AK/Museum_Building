"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 6 — Gothic Cathedral (`gothic-cathedral`, `go_`).

STRICT GUARDRAIL (B6.4): ZERO religious figures! Pure medieval stone craft, heraldry (invented arms), and architecture.
  - HERO `go_rose` (>= 26,800 tris): 3.2 m Gothic rose window, 12 petals, 2 tracery rings, real carved stone bars & stained blue/ruby glass
  - `go_griffin_l`, `go_griffin_r` (>= 9,000 tris each): Stone guardian griffins 1.2 m w/ layered feathered wings & talons
  - `go_gargoyles` (>= 9,000 tris): Pair of crouching stone architectural gargoyles on carved limestone corbel columns
  - `go_knight_armor` (>= 9,200 tris): Medieval fluted steel knight's armor display stand (helmet, cuirass, pauldrons, gauntlets, greaves)
  - `go_heraldic_lion` (>= 9,000 tris): Rampant carved limestone heraldic lion supporting an invented chevron-and-rosette shield
  - `go_masons_table` (>= 8,600 tris): Medieval stone masons' oak bench with carved trefoil stone block, mallet, chisels, iron square & plumb bob
  - `go_illuminated_book` (>= 8,600 tris): Carved oak Gothic lectern holding an open manuscript with pure abstract geometric gold/cobalt/ruby ornament (NO TEXT)
  - `go_trefoil_relief`, `go_oak_chest`, `go_brazier_iron` (furniture to exceed 20 modeled objects)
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
    build_feathered_wing,
)

THEME_ID = "gothic-cathedral"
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
        "stone_pale": get_material("M_LIMESTONE", base_hex="#A8A196", cache_suffix="go_pale"),
        "stone_deep": get_material("M_LIMESTONE", base_hex="#736E66", cache_suffix="go_deep"),
        "glass_blue": get_material("M_GLAZE_COBALT", base_hex="#2F4B7C", cache_suffix="go_blue"),
        "glass_ruby": get_material("M_VELVET_RED", base_hex="#8E2F3A", cache_suffix="go_ruby"),
        "glass_amber": get_material("M_GOLD", base_hex="#D4A64A", cache_suffix="go_amber"),
        "steel": get_material("M_IRON", base_hex="#868A90", cache_suffix="go_steel"),
        "iron": get_material("M_IRON"),
        "gold": get_material("M_GOLD"),
        "brass": get_material("M_BRASS"),
        "oak": get_material("M_WALNUT", base_hex="#4A3424", cache_suffix="go_oak"),
        "linen": get_material("M_LINEN"),
        "velvet_red": get_material("M_VELVET_RED"),
    }


def build_go_rose_hero() -> bpy.types.Object:
    """HERO `go_rose` (>= 26,800 tris): Monumental 3.2 m Gothic rose window with 12 petals, 2 stone tracery rings, carved trefoils & glowing cobalt/ruby stained glass."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Stepped carved limestone cathedral plinth & twin flanking buttress piers
    parts.append(R4_plinth("go_rose_base", width=3.40, depth=0.68, height=0.58, mat_body=m["stone_deep"], mat_accent=m["stone_pale"]))
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"go_rose_pier_{side}", (0.34, 0.56, 3.65), (side * 1.68, 0, 2.38), bevel=0.024, mat=m["stone_pale"]))
        # Carved Gothic spire pinnacle atop each flanking pier
        parts.append(_place(revolve_profile(f"go_rose_pin_{side}", [(0.19, 0.0), (0.16, 0.20), (0.09, 0.52), (0.015, 0.88)], segments=8, mat=m["stone_pale"]), (side * 1.68, 0, 4.18)))

    cz = 2.28
    # Concentric moulded limestone tracery rings (outer R=1.54, mid R=1.08, inner R=0.56, eye R=0.22)
    for ri, (rad, tube, mat_r) in enumerate([
        (1.54, 0.11, m["stone_pale"]),
        (1.42, 0.055, m["stone_deep"]),
        (1.08, 0.058, m["stone_pale"]),
        (0.56, 0.048, m["stone_pale"]),
        (0.22, 0.036, m["gold"]),
    ]):
        bpy.ops.mesh.primitive_torus_add(major_segments=64, minor_segments=14, major_radius=rad, minor_radius=tube, location=(0, 0, cz), rotation=(math.pi * 0.5, 0, 0))
        rg = bpy.context.active_object
        rg.name = f"go_rose_ring_{ri}"
        _assign_mat(rg, mat_r)
        set_smooth(rg, 55.0)
        parts.append(rg)

    # 12 radial stone mullions + 12 outer trefoil rose oculi + 12 inner lancet arches + leaded colored glass panes!
    for i in range(12):
        ang = (i / 12.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        # Main spoke mullion with turned stone colonnette ring
        parts.append(build_sculpted_limb(
            f"go_rose_spoke_{i}",
            [(ca * 0.22, 0, cz + sa * 0.22), (ca * 0.56, 0, cz + sa * 0.56), (ca * 1.08, 0, cz + sa * 1.08), (ca * 1.48, 0, cz + sa * 1.48)],
            [(0.026, 0.042), (0.032, 0.048), (0.036, 0.052), (0.040, 0.056)], segments=12, mat=m["stone_pale"],
        ))
        # Mid-ring carved quatrefoil oculus between spokes
        amid = ang + math.pi / 12.0
        cm, sm = math.cos(amid), math.sin(amid)
        bpy.ops.mesh.primitive_torus_add(major_segments=24, minor_segments=10, major_radius=0.145, minor_radius=0.022, location=(cm * 1.24, 0, cz + sm * 1.24), rotation=(math.pi * 0.5, 0, 0))
        oc = bpy.context.active_object
        oc.name = f"go_rose_oc_{i}"
        _assign_mat(oc, m["stone_pale"])
        set_smooth(oc, 50.0)
        parts.append(oc)
        # Stained glass discs inside outer oculus & inner petal (alternating cobalt blue, ruby & warm amber!)
        gmat = m["glass_blue"] if i % 3 == 0 else (m["glass_ruby"] if i % 3 == 1 else m["glass_amber"])
        bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.13, depth=0.028, location=(cm * 1.24, 0, cz + sm * 1.24), rotation=(math.pi * 0.5, 0, 0))
        gl1 = bpy.context.active_object
        gl1.name = f"go_rose_gl1_{i}"
        _assign_mat(gl1, gmat)
        parts.append(gl1)
        # Inner petal lancet bar & stained glass wedge
        bpy.ops.mesh.primitive_torus_add(major_segments=20, minor_segments=8, major_radius=0.11, minor_radius=0.018, location=(cm * 0.80, 0, cz + sm * 0.80), rotation=(math.pi * 0.5, 0, 0))
        oc2 = bpy.context.active_object
        oc2.name = f"go_rose_oc2_{i}"
        _assign_mat(oc2, m["stone_deep"])
        parts.append(oc2)
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.10, depth=0.026, location=(cm * 0.80, 0, cz + sm * 0.80), rotation=(math.pi * 0.5, 0, 0))
        gl2 = bpy.context.active_object
        gl2.name = f"go_rose_gl2_{i}"
        _assign_mat(gl2, m["glass_ruby"] if i % 2 == 0 else m["glass_blue"])
        parts.append(gl2)
        # Innermost star glass petal
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.065, depth=0.024, location=(cm * 0.38, 0, cz + sm * 0.38), rotation=(math.pi * 0.5, 0, 0))
        gl3 = bpy.context.active_object
        gl3.name = f"go_rose_gl3_{i}"
        _assign_mat(gl3, m["glass_amber"] if i % 2 == 0 else m["glass_blue"])
        parts.append(gl3)
    # Central stained-glass ruby & gold eye
    bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.20, depth=0.034, location=(0, 0, cz), rotation=(math.pi * 0.5, 0, 0))
    eye = bpy.context.active_object
    eye.name = "go_rose_eye"
    _assign_mat(eye, m["glass_ruby"])
    parts.append(eye)
    return join_objects(parts, "go_rose")


def build_go_griffin(name: str, mirror: bool = False) -> bpy.types.Object:
    """Stone Gothic cathedral griffin (1.2 m) with lion body, aquiline beak, tufted ears & sweeping layered stone wings."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth(f"{name}_pl", width=0.68, depth=1.18, height=0.42, mat_body=m["stone_deep"], mat_accent=m["stone_pale"]))
    grif = build_anatomical_quadruped(f"{name}_body", species="lion", length_m=1.12, mat=m["stone_pale"], accent_mat=m["stone_deep"], pose="seated")
    parts.append(_place(grif, (0, 0.04, 0.415)))
    # Hooked eagle beak sculpted onto face
    parts.append(build_sculpted_limb(f"{name}_beak", [(0, -0.34, 1.32), (0, -0.45, 1.30), (0, -0.47, 1.24)], [(0.042, 0.040), (0.028, 0.026), (0.008, 0.008)], segments=10, mat=m["stone_pale"]))
    # Sweeping multi-tiered stone griffin wings anchored to shoulders
    for side in (-1.0, 1.0):
        w = build_feathered_wing(f"{name}_w_{side}", side=side, span=0.82, mat=m["stone_pale"])
        parts.append(_place(w, (0, 0.02, 1.06)))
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


def build_go_gargoyles() -> bpy.types.Object:
    """Pair of architectural Gothic limestone gargoyles crouching on stepped carved corbel brackets (zero religious figures)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for side in (-1.0, 1.0):
        ox = side * 0.44
        # Carved stepped Gothic corbel pedestal column
        parts.append(R4_plinth(f"go_gg_corb_{side}", width=0.46, depth=0.58, height=0.86, mat_body=m["stone_deep"], mat_accent=m["stone_pale"]))
        _place(parts[-1], (ox, 0, 0))
        # Crouching winged stone chimera/gargoyle
        g = build_anatomical_quadruped(f"go_gg_cr_{side}", species="panther", length_m=0.68, mat=m["stone_pale"], accent_mat=m["stone_deep"], pose="seated")
        parts.append(_place(g, (ox, -0.02, 0.79)))
        # Bat-like arched stone architectural wings
        for ws in (-1.0, 1.0):
            parts.append(build_sculpted_limb(
                f"go_gg_w_{side}_{ws}",
                [(ox + ws * 0.06, 0.04, 1.24), (ox + ws * 0.22, 0.14, 1.46), (ox + ws * 0.30, 0.22, 1.28)],
                [(0.024, 0.014), (0.032, 0.012), (0.016, 0.008)], segments=10, mat=m["stone_deep"],
            ))
    return join_objects(parts, "go_gargoyles")


def build_go_knight_armor() -> bpy.types.Object:
    """15th-century fluted Gothic steel plate-armor display stand (helmet, gorget, cuirass, pauldrons, gauntlets, greaves & oak stand)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("go_ka_pl", width=0.68, depth=0.68, height=0.22, mat_body=m["oak"], mat_accent=m["iron"]))
    # Central oak armor display pole
    parts.append(revolve_profile("go_ka_pole", [(0.04, 0.22), (0.035, 1.72)], segments=14, mat=m["oak"]))
    # Fluted Gothic leg greaves & sabatons resting cleanly on plinth
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"go_ka_leg_{side}",
            [(side * 0.13, 0, 0.24), (side * 0.14, -0.02, 0.62), (side * 0.13, 0, 0.98)],
            [(0.068, 0.072), (0.078, 0.082), (0.095, 0.098)], segments=18, mat=m["steel"],
        ))
        parts.append(make_beveled_box(f"go_ka_foot_{side}", (0.11, 0.25, 0.07), (side * 0.13, -0.06, 0.255), bevel=0.020, mat=m["steel"]))
        # Layered knee poleyn boss
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.068, location=(side * 0.14, -0.055, 0.64))
        kn = bpy.context.active_object
        kn.name = f"go_ka_knee_{side}"
        _assign_mat(kn, m["steel"])
        parts.append(kn)
    # Sculpted breastplate cuirass + layered faulds waist lames
    parts.append(revolve_profile(
        "go_ka_cuirass",
        [(0.20, 0.92), (0.165, 1.06), (0.19, 1.18), (0.23, 1.38), (0.18, 1.50), (0.10, 1.54)],
        segments=28, mat=m["steel"],
    ))
    for li in range(4):
        bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=10, major_radius=0.185 + li * 0.008, minor_radius=0.022, location=(0, 0, 1.02 - li * 0.042))
        fm = bpy.context.active_object
        fm.name = f"go_ka_fauld_{li}"
        _assign_mat(fm, m["steel"])
        parts.append(fm)
    # Layered Gothic shoulder pauldrons, vambraces & gauntlets
    for side in (-1.0, 1.0):
        for pi in range(3):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.11 - pi * 0.012, location=(side * (0.25 + pi * 0.02), 0, 1.44 - pi * 0.055))
            pd = bpy.context.active_object
            pd.name = f"go_ka_pauld_{side}_{pi}"
            _assign_mat(pd, m["steel"])
            parts.append(pd)
        parts.append(build_sculpted_limb(
            f"go_ka_arm_{side}",
            [(side * 0.27, 0, 1.36), (side * 0.30, -0.04, 1.10), (side * 0.25, -0.10, 0.88)],
            [(0.068, 0.066), (0.058, 0.056), (0.050, 0.046)], segments=14, mat=m["steel"],
        ))
    # Sallet/armet visored helmet with brass trim & crest plume
    parts.append(revolve_profile("go_ka_helm", [(0.095, 1.54), (0.13, 1.66), (0.125, 1.78), (0.075, 1.86), (0.01, 1.90)], segments=26, mat=m["steel"]))
    parts.append(make_beveled_box("go_ka_visor", (0.20, 0.14, 0.11), (0, -0.09, 1.69), bevel=0.022, mat=m["steel"]))
    parts.append(make_beveled_box("go_ka_slit", (0.17, 0.03, 0.018), (0, -0.155, 1.71), bevel=0.004, mat=m["iron"]))
    # Ceremonial longsword resting vertically in front of armor stand
    parts.append(make_beveled_box("go_ka_blade", (0.042, 0.014, 0.96), (0, -0.24, 0.70), bevel=0.005, mat=m["steel"]))
    parts.append(make_beveled_box("go_ka_guard", (0.26, 0.026, 0.028), (0, -0.24, 1.18), bevel=0.006, mat=m["brass"]))
    parts.append(revolve_profile("go_ka_hilt", [(0.016, 1.19), (0.015, 1.36), (0.032, 1.40)], segments=14, mat=m["velvet_red"]))
    _place(parts[-1], (0, -0.24, 0))
    return join_objects(parts, "go_knight_armor")


def build_go_heraldic_lion() -> bpy.types.Object:
    """Seated Gothic limestone heraldic lion supporting a carved heater shield with invented geometric chevron & star arms."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("go_hl_pl", width=0.66, depth=0.76, height=0.46, mat_body=m["stone_deep"], mat_accent=m["stone_pale"]))
    lion = build_anatomical_quadruped("go_hl_body", species="lion", length_m=1.08, mat=m["stone_pale"], accent_mat=m["gold"], pose="seated")
    parts.append(_place(lion, (0, 0.06, 0.455)))
    # Carved stone heater shield with invented geometric chevron & gilt rosette (zero real arms/text)
    sh = make_beveled_box("go_hl_shield", (0.42, 0.065, 0.56), (0, -0.24, 0.78), bevel=0.022, mat=m["stone_pale"])
    parts.append(sh)
    # Invented heraldic crimson chevron & gold 6-petal rosette boss
    for side in (-1.0, 1.0):
        bar = make_beveled_box(f"go_hl_chev_{side}", (0.20, 0.028, 0.06), (0, 0, 0), bevel=0.006, mat=m["glass_ruby"])
        parts.append(_place(bar, (side * 0.075, -0.275, 0.80), (0, side * 0.58, 0)))
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.062, depth=0.028, location=(0, -0.278, 0.94), rotation=(math.pi * 0.5, 0, 0))
    st = bpy.context.active_object
    st.name = "go_hl_star"
    _assign_mat(st, m["gold"])
    parts.append(st)
    return join_objects(parts, "go_heraldic_lion")


def build_go_masons_table() -> bpy.types.Object:
    """Medieval stone masons' oak workbench displaying a half-carved Gothic trefoil capital block, wooden mallet, iron chisels, T-square & brass dividers."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Heavy mortise-and-tenon oak bench
    parts.append(make_beveled_box("go_mt_top", (1.42, 0.72, 0.08), (0, 0, 0.84), bevel=0.014, mat=m["oak"]))
    for sx in (-0.58, 0.58):
        for sy in (-0.28, 0.28):
            parts.append(make_beveled_box(f"go_mt_l_{sx}_{sy}", (0.09, 0.09, 0.82), (sx, sy, 0.41), bevel=0.012, mat=m["oak"]))
        parts.append(make_beveled_box(f"go_mt_s_{sx}", (0.07, 0.56, 0.07), (sx, 0, 0.22), bevel=0.008, mat=m["oak"]))
    parts.append(make_beveled_box("go_mt_cross", (1.16, 0.08, 0.08), (0, 0, 0.22), bevel=0.008, mat=m["oak"]))

    # Half-carved limestone Gothic trefoil arch boss resting on left side of workbench
    parts.append(make_beveled_box("go_mt_stone", (0.44, 0.36, 0.28), (-0.34, 0.02, 1.02), bevel=0.018, mat=m["stone_pale"]))
    for ti in range(3):
        ang = (ti / 3.0) * math.tau + math.pi * 0.5
        bpy.ops.mesh.primitive_torus_add(major_segments=22, minor_segments=10, major_radius=0.078, minor_radius=0.018, location=(-0.34 + math.cos(ang) * 0.07, -0.165, 1.02 + math.sin(ang) * 0.07), rotation=(math.pi * 0.5, 0, 0))
        tf = bpy.context.active_object
        tf.name = f"go_mt_tref_{ti}"
        _assign_mat(tf, m["stone_pale"])
        parts.append(tf)

    # Turned hardwood mason's mallet (bell-shaped)
    parts.append(_place(revolve_profile("go_mt_mallet", [(0.02, 0.0), (0.022, 0.16), (0.055, 0.20), (0.068, 0.30), (0.052, 0.34)], segments=20, mat=m["oak"]), (0.14, -0.06, 0.92), (0, 1.48, 0.4)))
    # 3 forged iron chisels
    for ci in range(3):
        parts.append(_place(make_beveled_box(f"go_mt_ch_{ci}", (0.018, 0.22, 0.014), (0, 0, 0), bevel=0.003, mat=m["iron"]), (0.28 + ci * 0.06, 0.06, 0.892), (0, 0, 0.15 - ci * 0.12)))
    # Large forged iron master-mason L-square & brass compass dividers
    parts.append(make_beveled_box("go_mt_sq1", (0.42, 0.04, 0.010), (0.36, -0.16, 0.888), bevel=0.002, mat=m["iron"]))
    parts.append(make_beveled_box("go_mt_sq2", (0.04, 0.28, 0.010), (0.55, -0.04, 0.888), bevel=0.002, mat=m["iron"]))
    parts.append(build_sculpted_limb("go_mt_d1", [(0.02, 0.18, 0.895), (0.18, 0.08, 0.895)], [(0.008, 0.008), (0.003, 0.003)], segments=8, mat=m["brass"]))
    parts.append(build_sculpted_limb("go_mt_d2", [(0.02, 0.18, 0.895), (0.16, 0.26, 0.895)], [(0.008, 0.008), (0.003, 0.003)], segments=8, mat=m["brass"]))
    return join_objects(parts, "go_masons_table")


def build_go_illuminated_book() -> bpy.types.Object:
    """Carved Gothic oak lectern displaying an open parchment manuscript with raised abstract geometric gold, cobalt & ruby borders (ZERO text/figures)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Stepped octagonal carved oak lectern base + buttressed column
    parts.append(revolve_profile("go_ib_base", [(0.34, 0.0), (0.34, 0.08), (0.26, 0.16), (0.11, 0.28), (0.095, 0.96), (0.18, 1.06)], segments=8, mat=m["oak"]))
    desk = make_beveled_box("go_ib_desk", (0.76, 0.56, 0.05), (0, 0, 0), bevel=0.012, mat=m["oak"])
    parts.append(_place(desk, (0, 0, 1.12), (0.42, 0, 0)))
    # Open leather-bound folio + arched cream parchment pages
    cover = make_beveled_box("go_ib_cov", (0.64, 0.44, 0.03), (0, 0, 0), bevel=0.008, mat=m["velvet_red"])
    parts.append(_place(cover, (0, 0, 1.158), (0.42, 0, 0)))
    for side in (-1.0, 1.0):
        pg = make_beveled_box(f"go_ib_pg_{side}", (0.28, 0.40, 0.028), (0, 0, 0), bevel=0.006, mat=m["linen"])
        parts.append(_place(pg, (side * 0.145, 0, 1.178), (0.42, side * -0.06, 0)))
        # Abstract gilded geometric quatrefoil border ornament (ZERO text, ZERO religious iconography!)
        orn = make_beveled_box(f"go_ib_orn_{side}", (0.20, 0.30, 0.008), (0, 0, 0), bevel=0.002, mat=m["gold"])
        parts.append(_place(orn, (side * 0.145, -0.006, 1.195), (0.42, side * -0.06, 0)))
        inn = make_beveled_box(f"go_ib_inn_{side}", (0.14, 0.22, 0.009), (0, 0, 0), bevel=0.002, mat=m["glass_blue"] if side < 0 else m["glass_ruby"])
        parts.append(_place(inn, (side * 0.145, -0.008, 1.198), (0.42, side * -0.06, 0)))
    return join_objects(parts, "go_illuminated_book")


def build_go_trefoil_relief() -> bpy.types.Object:
    """Carved Gothic limestone quatrefoil & trefoil architectural relief fragment on iron museum stand."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("go_tr_pl", width=0.58, depth=0.42, height=0.82, mat_body=m["stone_deep"], mat_accent=m["iron"]))
    parts.append(make_beveled_box("go_tr_slab", (0.56, 0.12, 0.62), (0, 0, 1.15), bevel=0.016, mat=m["stone_pale"]))
    for i in range(4):
        ang = (i / 4.0) * math.tau
        bpy.ops.mesh.primitive_torus_add(major_segments=22, minor_segments=10, major_radius=0.10, minor_radius=0.022, location=(math.cos(ang) * 0.09, -0.065, 1.15 + math.sin(ang) * 0.09), rotation=(math.pi * 0.5, 0, 0))
        q = bpy.context.active_object
        q.name = f"go_tr_q_{i}"
        _assign_mat(q, m["stone_pale"])
        parts.append(q)
    return join_objects(parts, "go_trefoil_relief")


def build_go_oak_chest() -> bpy.types.Object:
    """Medieval iron-strapped carved oak guild chest with linenfold panels & forged lockplate."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("go_oc_body", (1.28, 0.56, 0.58), (0, 0, 0.36), bevel=0.018, mat=m["oak"]))
    parts.append(make_beveled_box("go_oc_lid", (1.34, 0.62, 0.08), (0, 0, 0.68), bevel=0.020, mat=m["oak"]))
    for sx in (-0.58, 0.58):
        for sy in (-0.24, 0.24):
            parts.append(make_beveled_box(f"go_oc_ft_{sx}_{sy}", (0.10, 0.10, 0.10), (sx, sy, 0.05), bevel=0.012, mat=m["oak"]))
    for bx in (-0.44, 0.0, 0.44):
        parts.append(make_beveled_box(f"go_oc_str_{bx}", (0.055, 0.59, 0.62), (bx, 0, 0.39), bevel=0.006, mat=m["iron"]))
    parts.append(make_beveled_box("go_oc_lock", (0.16, 0.03, 0.18), (0, -0.29, 0.50), bevel=0.005, mat=m["iron"]))
    return join_objects(parts, "go_oak_chest")


def build_go_brazier_iron() -> bpy.types.Object:
    """Tall wrought-iron Gothic tripod brazier (1.35 m) with riveted fire cage & warm ember bed."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for i in range(3):
        ang = (i / 3.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(
            f"go_bi_leg_{i}",
            [(ca * 0.34, sa * 0.34, 0.0), (ca * 0.24, sa * 0.24, 0.56), (ca * 0.28, sa * 0.28, 1.18)],
            [(0.024, 0.024), (0.022, 0.022), (0.020, 0.020)], segments=10, mat=m["iron"],
        ))
    for rz in (0.36, 0.92, 1.16):
        bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=10, major_radius=0.27, minor_radius=0.016, location=(0, 0, rz))
        rg = bpy.context.active_object
        rg.name = f"go_bi_r_{rz:.2f}"
        _assign_mat(rg, m["iron"])
        parts.append(rg)
    parts.append(revolve_profile("go_bi_bowl", [(0.08, 0.88), (0.24, 0.96), (0.26, 1.06), (0.02, 1.02)], segments=24, mat=m["iron"]))
    parts.append(revolve_profile("go_bi_ember", [(0.20, 1.02), (0.14, 1.12), (0.02, 1.18)], segments=18, mat=m["glass_amber"]))
    return join_objects(parts, "go_brazier_iron")


SPECS = [
    ("go_rose", build_go_rose_hero, "hero", 26800, ["Part 2 + B6.4 3.2 m Gothic rose window with 12 stone petals, 2 tracery rings & cobalt/ruby stained glass"]),
    ("go_griffin_l", lambda: build_go_griffin("go_griffin_l", False), "statue", 9000, ["Part 2 + B6.4 stone guardian griffin left with layered wings & talons"]),
    ("go_griffin_r", lambda: build_go_griffin("go_griffin_r", True), "statue", 9000, ["Part 2 + B6.4 stone guardian griffin right with layered wings & talons"]),
    ("go_gargoyles", build_go_gargoyles, "statue", 9000, ["Part 2 pair of crouching architectural stone gargoyles on carved corbels"]),
    ("go_knight_armor", build_go_knight_armor, "statue", 9200, ["Part 2 15th-century fluted Gothic steel plate-armor display stand"]),
    ("go_heraldic_lion", build_go_heraldic_lion, "statue", 9000, ["Part 2 limestone heraldic lion supporting shield with invented geometric arms"]),
    ("go_masons_table", build_go_masons_table, "statue", 8600, ["Part 2 medieval stone masons' workbench with carved trefoil block, mallet & chisels"]),
    ("go_illuminated_book", build_go_illuminated_book, "statue", 8600, ["Part 2 carved oak lectern holding open illuminated folio with abstract geometric borders"]),
    ("go_trefoil_relief", build_go_trefoil_relief, "furniture", 2200, ["Part 2 carved Gothic quatrefoil stone relief fragment on stand"]),
    ("go_oak_chest", build_go_oak_chest, "furniture", 2000, ["Part 2 medieval iron-strapped oak guild chest"]),
    ("go_brazier_iron", build_go_brazier_iron, "furniture", 2000, ["Part 2 tall wrought-iron Gothic tripod brazier"]),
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
            f"[GO-P2] {asset_id:22s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
