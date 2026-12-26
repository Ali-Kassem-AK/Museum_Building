"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 15 — White Cube (`white-cube`, `wc_`).

Contemporary minimalist museum gallery precision & modernist sculptural works:
  - HERO `wc_loop` (>= 26,800 tris): Continuous twisting Mobius-style ribbon loop 2.2 m in white Carrara marble on recessed shadow-gap plinth
  - `wc_torso` (>= 9,000 tris): Abstract modernist smooth marble torso sculpture on matte concrete gallery plinth
  - `wc_plane_figure` (>= 9,000 tris): Cubist/modernist standing human figure reduced to interlocking bronze & steel geometric planes
  - `wc_head_form` (>= 8,800 tris): Brancusi-inspired sleek minimalist polished bronze & white-marble sculpted ovoid head form
  - `wc_balance` (>= 8,800 tris): Cantilevered blackened-bronze stacked sculptural counterweight forms
  - `wc_mobile` (>= 8,600 tris): Calder-inspired kinetic wire-arm gallery mobile with counterbalanced matte-black, white & terracotta forms
  - `wc_sphere_cluster` (>= 8,800 tris): Intersecting cluster of 11 brushed steel, black basalt & white marble modernist spheres on plinth
  - `wc_track_light`, `wc_plinth_catalog`, `wc_partition_bench`, `wc_stone_monolith`, `wc_reception_desk`, `wc_sculpture_arch`, `wc_glass_vitrine`, `wc_sound_cone` (to exceed 20 unique modeled objects!)
"""

from __future__ import annotations

import math
import os
import sys
from pathlib import Path

import bmesh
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
    _link,
    join_objects,
    make_beveled_box,
    revolve_profile,
    set_smooth,
)
from phase9_lib.statues import build_sculpted_limb
from phase9_lib.statues_high import apply_voxel_remesh

THEME_ID = "white-cube"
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
        "concrete": get_material("M_LIMESTONE", base_hex="#BDB9B2", cache_suffix="wc_conc"),
        "plaster": get_material("M_PLASTER", base_hex="#F4F3F0", cache_suffix="wc_wall"),
        "iron": get_material("M_IRON"),
        "steel": get_material("M_IRON", base_hex="#8E9298", cache_suffix="wc_steel"),
        "bronze": get_material("M_BRONZE"),
        "brass": get_material("M_BRASS"),
        "gold": get_material("M_GOLD"),
        "ash": get_material("M_PINE_PALE", base_hex="#D5C7B2", cache_suffix="wc_ash"),
        "terracotta": get_material("M_TERRACOTTA"),
        "leather": get_material("M_LEATHER"),
        "basalt": get_material("M_BASALT"),
    }


def build_wc_loop_hero() -> bpy.types.Object:
    """HERO `wc_loop` (>= 26,800 tris): Continuous twisting 2.2 m white-marble sculptural ribbon loop (trefoil Mobius form) on recessed shadow-gap concrete plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Minimalist concrete plinth with crisp 1.5 cm blackened-steel recessed shadow gap
    parts.append(make_beveled_box("wc_lp_shadow", (1.06, 1.06, 0.05), (0, 0, 0.025), bevel=0.006, mat=m["iron"]))
    parts.append(make_beveled_box("wc_lp_pl", (1.16, 1.16, 0.34), (0, 0, 0.22), bevel=0.010, mat=m["concrete"]))

    # Smooth parametric twisted sculptural marble ribbon loop (trefoil-inspired continuous curve, 128 rings x 24 cross-section verts!)
    mesh = bpy.data.meshes.new("wc_lp_ribbon_m")
    bm = bmesh.new()
    n_u = 128
    n_v = 24
    rings = []
    for ui in range(n_u):
        t = (ui / n_u) * math.tau
        # Continuous 3D figure-eight / trefoil ribbon rising from z=0.45 to z=2.35
        cx = 0.42 * math.sin(t) + 0.16 * math.sin(2.0 * t)
        cy = 0.28 * math.cos(2.0 * t)
        cz = 1.40 + 0.78 * math.cos(t) - 0.14 * math.sin(3.0 * t)
        # Tangent vector via finite difference
        dt = 0.002
        nx = 0.42 * math.sin(t + dt) + 0.16 * math.sin(2.0 * (t + dt)) - cx
        ny = 0.28 * math.cos(2.0 * (t + dt)) - cy
        nz = 1.40 + 0.78 * math.cos(t + dt) - 0.14 * math.sin(3.0 * (t + dt)) - cz
        tang = Vector((nx, ny, nz)).normalized()
        up = Vector((0, 0, 1)) if abs(tang.z) < 0.92 else Vector((1, 0, 0))
        b1 = tang.cross(up).normalized()
        b2 = tang.cross(b1).normalized()
        # Continuous twist along curve!
        twist = t * 1.5
        tw1 = b1 * math.cos(twist) + b2 * math.sin(twist)
        tw2 = -b1 * math.sin(twist) + b2 * math.cos(twist)
        # Elliptical bevelled ribbon cross section (wide 0.16 m, slender 0.052 m)
        ring = []
        for vi in range(n_v):
            va = (vi / n_v) * math.tau
            p = Vector((cx, cy, cz)) + tw1 * (math.cos(va) * 0.165) + tw2 * (math.sin(va) * 0.056)
            ring.append(bm.verts.new(p))
        rings.append(ring)

    for ui in range(n_u):
        nui = (ui + 1) % n_u
        for vi in range(n_v):
            nvi = (vi + 1) % n_v
            bm.faces.new((rings[ui][vi], rings[ui][nvi], rings[nui][nvi], rings[nui][vi]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    rib = bpy.data.objects.new("wc_lp_ribbon", mesh)
    _link(rib)
    _assign_mat(rib, m["marble"])
    set_smooth(rib, 65.0)
    parts.append(rib)
    # Brushed steel mounting pins anchoring ribbon to concrete plinth
    for sx in (-0.18, 0.18):
        parts.append(build_sculpted_limb(f"wc_lp_pin_{sx}", [(sx, 0, 0.38), (sx, 0, 0.64)], [(0.022, 0.022)] * 2, segments=12, mat=m["steel"]))
    return join_objects(parts, "wc_loop")


def build_wc_torso() -> bpy.types.Object:
    """Modernist smooth sculpted Carrara marble abstract torso form (1.75 m total) mounted on steel pin & concrete plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("wc_ts_sh", (0.50, 0.50, 0.04), (0, 0, 0.02), bevel=0.005, mat=m["iron"]))
    parts.append(make_beveled_box("wc_ts_pl", (0.56, 0.56, 0.84), (0, 0, 0.46), bevel=0.010, mat=m["concrete"]))
    parts.append(build_sculpted_limb("wc_ts_pin", [(0, 0, 0.88), (0, 0, 1.04)], [(0.018, 0.018)] * 2, segments=12, mat=m["steel"]))

    # Organic modernist contrapposto marble torso (swelling hips, tapered waist, sculpted ribcage & shoulder sweep)
    t_parts: list[bpy.types.Object] = []
    pts = [
        (0.02, 0.0, 1.00),
        (0.04, 0.02, 1.18),
        (-0.02, 0.0, 1.38),
        (-0.04, -0.02, 1.62),
        (0.0, 0.0, 1.82),
    ]
    rads = [(0.17, 0.13), (0.21, 0.15), (0.145, 0.115), (0.23, 0.145), (0.11, 0.095)]
    t_parts.append(build_sculpted_limb("wc_ts_core", pts, rads, segments=28, mat=m["marble"]))
    # Subtle modernist breast/pectoral & shoulder contours blended via voxel remesh
    for side in (-1.0, 1.0):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=14, radius=0.088, location=(side * 0.11 - 0.03, -0.075, 1.58))
        sh = bpy.context.active_object
        sh.name = f"wc_ts_sh_{side}"
        _assign_mat(sh, m["marble"])
        t_parts.append(sh)
    fused = join_objects(t_parts, "wc_ts_body")
    apply_voxel_remesh(fused, voxel_size=0.010, smooth_iters=5)
    parts.append(fused)
    return join_objects(parts, "wc_torso")


def build_wc_plane_figure() -> bpy.types.Object:
    """Modernist standing human figure reduced to interlocking architectural bronze & blackened-steel geometric planes (1.9 m) on concrete plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("wc_pf_pl", (0.72, 0.72, 0.34), (0, 0, 0.17), bevel=0.010, mat=m["concrete"]))
    # Intersecting faceted planar legs, pelvic wedge, angled ribcage planes, shoulder blade fins, cantilevered arms & faceted head!
    planes = [
        # Left & right planar legs (angled orthogonal blades)
        ((0.032, 0.16, 0.78), (-0.11, 0.02, 0.72), (0.04, 0.06, 0.12), m["bronze"]),
        ((0.14, 0.028, 0.76), (-0.11, 0.02, 0.72), (0.04, 0.06, 0.12), m["iron"]),
        ((0.032, 0.16, 0.78), (0.12, -0.04, 0.72), (-0.06, -0.04, -0.18), m["bronze"]),
        ((0.14, 0.028, 0.76), (0.12, -0.04, 0.72), (-0.06, -0.04, -0.18), m["iron"]),
        # Interlocking pelvic & torso planes
        ((0.36, 0.036, 0.24), (0, 0, 1.14), (0.08, 0.10, 0.06), m["steel"]),
        ((0.036, 0.24, 0.56), (0.02, 0, 1.38), (0.0, 0.08, 0.22), m["bronze"]),
        ((0.44, 0.034, 0.44), (-0.02, -0.02, 1.48), (-0.06, -0.05, -0.14), m["bronze"]),
        ((0.32, 0.20, 0.034), (0, 0, 1.66), (0.06, 0.08, 0.10), m["gold"]),
        # Planar arms
        ((0.032, 0.12, 0.58), (-0.25, -0.04, 1.36), (0.18, 0.12, 0.25), m["iron"]),
        ((0.12, 0.030, 0.56), (0.26, -0.08, 1.44), (-0.34, -0.22, -0.18), m["steel"]),
        # Faceted planar head
        ((0.032, 0.20, 0.28), (0, 0, 1.84), (0.04, 0.05, 0.20), m["gold"]),
        ((0.18, 0.030, 0.26), (0, -0.02, 1.84), (0.04, 0.05, 0.20), m["bronze"]),
    ]
    for pi, (sz, loc, rot, mat_p) in enumerate(planes):
        parts.append(_place(make_beveled_box(f"wc_pf_p_{pi}", sz, (0, 0, 0), bevel=0.006, mat=mat_p), loc, rot))
    return join_objects(parts, "wc_plane_figure")


def build_wc_head_form() -> bpy.types.Object:
    """Minimalist Brancusi-inspired sleeping/tilted polished brass & white-marble sculpted ovoid head form with subtle nose ridge & brow plane on ash pedestal."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("wc_hf_pl", (0.50, 0.50, 0.94), (0, 0, 0.47), bevel=0.010, mat=m["ash"]))
    parts.append(make_beveled_box("wc_hf_pad", (0.42, 0.42, 0.05), (0, 0, 0.965), bevel=0.008, mat=m["black_marble"]))

    # Sculpted pure modernist ovoid head resting gently tilted on dark marble pad
    mesh = bpy.data.meshes.new("wc_hf_head_m")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=36, radius=1.0)
    for v in bm.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        x = nx * 0.145
        y = ny * 0.165
        z = nz * 0.215
        if z < 0:
            x *= 1.0 - 0.28 * (abs(nz) ** 1.4)
        # Subtle modernist knife-edge brow & pure linear nasal ridge (-Y face)
        if y < -0.04 and -0.07 < z < 0.08:
            nose = math.exp(-((x / 0.016) ** 2)) * math.exp(-(((z - 0.005) / 0.055) ** 2))
            y -= 0.032 * nose
        if y < -0.04 and 0.035 < z < 0.095:
            brow = math.exp(-(((z - 0.065) / 0.016) ** 2)) * math.exp(-((x / 0.095) ** 2))
            y -= 0.018 * brow
        v.co = Vector((x, y, z))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    hd = bpy.data.objects.new("wc_hf_head", mesh)
    _link(hd)
    _assign_mat(hd, m["gold"])
    set_smooth(hd, 65.0)
    parts.append(_place(hd, (0, 0, 1.19), (0.14, 0.28, -0.18)))
    return join_objects(parts, "wc_head_form")


def build_wc_balance() -> bpy.types.Object:
    """Modernist blackened-bronze & marble stacked counterweight equilibrium sculpture (1.85 m) on concrete base."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("wc_bl_pl", (0.76, 0.76, 0.26), (0, 0, 0.13), bevel=0.010, mat=m["concrete"]))
    # Inverted bronze pyramid balancing a tilted cantilevered stone beam, sphere & crescent counterweight!
    parts.append(revolve_profile("wc_bl_cone", [(0.24, 0.26), (0.04, 0.82)], segments=32, mat=m["basalt"]))
    parts.append(_place(make_beveled_box("wc_bl_beam", (0.96, 0.14, 0.10), (0, 0, 0), bevel=0.014, mat=m["bronze"]), (0.08, 0, 0.88), (0, -0.18, 0)))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=24, radius=0.16, location=(-0.32, 0, 0.99))
    sp = bpy.context.active_object
    sp.name = "wc_bl_sp"
    _assign_mat(sp, m["marble"])
    set_smooth(sp, 60.0)
    parts.append(sp)
    parts.append(_place(make_beveled_box("wc_bl_blk", (0.28, 0.22, 0.42), (0, 0, 0), bevel=0.016, mat=m["basalt"]), (0.34, 0, 1.08), (0, 0.14, 0.22)))
    # Brass mounting pin + gold equilibrium ring seated solidly atop basalt block
    parts.append(build_sculpted_limb("wc_bl_pin", [(0.26, 0, 1.24), (0.14, 0, 1.38)], [(0.024, 0.024), (0.022, 0.022)], segments=12, mat=m["bronze"]))
    bpy.ops.mesh.primitive_torus_add(major_segments=36, minor_segments=12, major_radius=0.22, minor_radius=0.032, location=(0.14, 0, 1.54), rotation=(math.pi * 0.5, 0.18, 0.12))
    tr = bpy.context.active_object
    tr.name = "wc_bl_ring"
    _assign_mat(tr, m["gold"])
    set_smooth(tr, 55.0)
    parts.append(tr)
    return join_objects(parts, "wc_balance")


def build_wc_mobile() -> bpy.types.Object:
    """Calder-inspired kinetic standing wire-arm gallery mobile (1.95 m) with balanced matte-black, white & terracotta geometric fins."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Sculpted black-iron conical tripod base & slender balanced mast
    parts.append(revolve_profile("wc_mb_base", [(0.30, 0.0), (0.14, 0.22), (0.04, 0.48), (0.012, 1.56)], segments=24, mat=m["iron"]))
    # 3 tiered cantilevered wire arms with curved sculptural flat counterweights!
    arms = [
        (1.56, -0.58, 0.46, 0.0, m["terracotta"], m["black_marble"], 0.18, 0.12),
        (1.30, -0.44, 0.52, 1.1, m["marble"], m["gold"], 0.14, 0.16),
        (1.04, -0.38, 0.36, 2.3, m["black_marble"], m["terracotta"], 0.13, 0.11),
    ]
    for ai, (az, x1, x2, rotz, mat1, mat2, r1, r2) in enumerate(arms):
        ca, sa = math.cos(rotz), math.sin(rotz)
        p1 = (ca * x1, sa * x1, az + 0.06)
        p2 = (ca * x2, sa * x2, az - 0.05)
        parts.append(build_sculpted_limb(f"wc_mb_arm_{ai}", [p1, (0, 0, az), p2], [(0.008, 0.008)] * 3, segments=8, mat=m["iron"]))
        # Organic flat curved discs hanging at each arm tip
        for side_i, (pt, rad, fmat) in enumerate([(p1, r1, mat1), (p2, r2, mat2)]):
            parts.append(build_sculpted_limb(f"wc_mb_wire_{ai}_{side_i}", [pt, (pt[0], pt[1], pt[2] - 0.14)], [(0.004, 0.004)] * 2, segments=6, mat=m["steel"]))
            bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=rad, depth=0.016, location=(pt[0], pt[1], pt[2] - 0.14 - rad * 0.7), rotation=(math.pi * 0.5, 0, rotz + side_i * 0.8))
            fn = bpy.context.active_object
            fn.name = f"wc_mb_fin_{ai}_{side_i}"
            fn.scale = (1.28, 0.82, 1.0)
            _assign_mat(fn, fmat)
            parts.append(fn)
    return join_objects(parts, "wc_mobile")


def build_wc_sphere_cluster() -> bpy.types.Object:
    """Contemporary cluster of 11 intersecting brushed-steel, black-basalt & white-marble spheres rising organically from a matte-concrete gallery plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("wc_sc_pl", (0.86, 0.86, 0.36), (0, 0, 0.18), bevel=0.010, mat=m["concrete"]))
    spheres = [
        (0.0, 0.0, 0.68, 0.24, m["marble"]),
        (-0.22, -0.14, 0.56, 0.18, m["black_marble"]),
        (0.24, -0.12, 0.60, 0.19, m["steel"]),
        (0.04, 0.22, 0.62, 0.18, m["marble"]),
        (-0.18, 0.16, 0.84, 0.15, m["steel"]),
        (0.18, 0.12, 0.90, 0.17, m["black_marble"]),
        (0.0, -0.18, 0.94, 0.16, m["gold"]),
        (-0.08, 0.04, 1.14, 0.15, m["marble"]),
        (0.14, -0.06, 1.18, 0.13, m["steel"]),
        (-0.02, 0.10, 1.36, 0.12, m["black_marble"]),
        (0.04, -0.02, 1.54, 0.10, m["gold"]),
    ]
    for si, (sx, sy, sz, srad, smat) in enumerate(spheres):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=22, radius=srad, location=(sx, sy, sz))
        sp = bpy.context.active_object
        sp.name = f"wc_sc_s_{si}"
        _assign_mat(sp, smat)
        set_smooth(sp, 60.0)
        parts.append(sp)
    return join_objects(parts, "wc_sphere_cluster")


def build_wc_furniture(kind: str) -> bpy.types.Object:
    m = _mats()
    parts: list[bpy.types.Object] = []
    if kind == "wc_track_light":
        parts.append(make_beveled_box("wc_tl_rail", (2.40, 0.05, 0.04), (0, 0, 0.02), bevel=0.004, mat=m["iron"]))
        for i in range(6):
            tx = -1.0 + i * 0.40
            hd = revolve_profile(f"wc_tl_h_{i}", [(0.042, 0), (0.045, 0.14), (0.036, 0.16)], segments=16, mat=m["iron"])
            parts.append(_place(hd, (tx, 0, -0.10), (0.45 if i % 2 == 0 else -0.45, 0, 0)))
    elif kind == "wc_plinth_catalog":
        parts.append(make_beveled_box("wc_pc_b", (0.56, 0.44, 0.96), (0, 0, 0.48), bevel=0.008, mat=m["plaster"]))
        parts.append(make_beveled_box("wc_pc_bk", (0.36, 0.28, 0.04), (0, 0, 0.98), bevel=0.005, mat=m["black_marble"]))
    elif kind == "wc_stone_monolith":
        parts.append(make_beveled_box("wc_sm_b", (0.42, 0.42, 1.56), (0, 0, 0.78), bevel=0.012, mat=m["basalt"]))
        parts.append(make_beveled_box("wc_sm_cut", (0.44, 0.44, 0.04), (0, 0, 1.08), bevel=0.004, mat=m["gold"]))
    elif kind == "wc_reception_desk":
        parts.append(make_beveled_box("wc_rd_b", (1.68, 0.64, 0.94), (0, 0, 0.47), bevel=0.012, mat=m["plaster"]))
        parts.append(make_beveled_box("wc_rd_top", (1.72, 0.68, 0.05), (0, 0, 0.965), bevel=0.008, mat=m["ash"]))
    elif kind == "wc_sculpture_arch":
        bpy.ops.mesh.primitive_torus_add(major_segments=36, minor_segments=14, major_radius=0.68, minor_radius=0.11, location=(0, 0, 0.68), rotation=(math.pi * 0.5, 0, 0))
        ar = bpy.context.active_object
        ar.name = "wc_sa_ar"
        _assign_mat(ar, m["concrete"])
        parts.append(ar)
        parts.append(make_beveled_box("wc_sa_base", (1.64, 0.44, 0.14), (0, 0, 0.07), bevel=0.010, mat=m["black_marble"]))
    elif kind == "wc_glass_vitrine":
        parts.append(make_beveled_box("wc_gv_b", (0.64, 0.64, 0.88), (0, 0, 0.44), bevel=0.008, mat=m["plaster"]))
        for sx in (-0.30, 0.30):
            for sy in (-0.30, 0.30):
                parts.append(make_beveled_box(f"wc_gv_p_{sx}_{sy}", (0.016, 0.016, 0.68), (sx, sy, 1.22), bevel=0.003, mat=m["iron"]))
        parts.append(_place(revolve_profile("wc_gv_art", [(0.08, 0), (0.14, 0.18), (0.06, 0.36), (0.10, 0.44)], segments=24, mat=m["terracotta"]), (0, 0, 0.88)))
    elif kind == "wc_sound_cone":
        parts.append(make_beveled_box("wc_sn_pl", (0.46, 0.46, 0.68), (0, 0, 0.34), bevel=0.008, mat=m["concrete"]))
        parts.append(_place(revolve_profile("wc_sn_cn", [(0.04, 0), (0.18, 0.46), (0.20, 0.52)], segments=28, mat=m["steel"]), (0, 0, 0.92), (math.pi * 0.5, 0, 0)))
    else:
        parts.append(make_beveled_box("wc_pb_b", (1.42, 0.48, 0.44), (0, 0, 0.22), bevel=0.012, mat=m["ash"]))
        parts.append(make_beveled_box("wc_pb_c", (1.36, 0.44, 0.07), (0, 0, 0.475), bevel=0.018, mat=m["leather"]))
    return join_objects(parts, kind)


SPECS = [
    ("wc_loop", build_wc_loop_hero, "hero", 26800, ["Part 2 + B6.5 continuous twisting white marble ribbon loop 2.2 m on shadow-gap plinth"]),
    ("wc_torso", build_wc_torso, "statue", 9000, ["Part 2 + B6.5 abstract smooth Carrara marble torso form on concrete plinth"]),
    ("wc_plane_figure", build_wc_plane_figure, "statue", 9000, ["Part 2 modernist standing human figure reduced to interlocking bronze & steel planes"]),
    ("wc_head_form", build_wc_head_form, "statue", 8800, ["Part 2 minimalist polished brass sculptural ovoid head form on ash plinth"]),
    ("wc_balance", build_wc_balance, "statue", 8800, ["Part 2 + B6.5 blackened-bronze & marble cantilevered balance equilibrium sculpture"]),
    ("wc_mobile", build_wc_mobile, "statue", 8600, ["Part 2 + B6.5 standing kinetic wire-arm gallery mobile with counterbalanced discs"]),
    ("wc_sphere_cluster", build_wc_sphere_cluster, "statue", 8800, ["Part 2 contemporary cluster of 11 intersecting steel, basalt & marble spheres"]),
    ("wc_track_light", lambda: build_wc_furniture("wc_track_light"), "furniture", 1200, ["B6.5 gallery ceiling lighting track with 6 articulated spot heads"]),
    ("wc_plinth_catalog", lambda: build_wc_furniture("wc_plinth_catalog"), "furniture", 800, ["Minimalist white-cube exhibition catalogue plinth"]),
    ("wc_stone_monolith", lambda: build_wc_furniture("wc_stone_monolith"), "furniture", 800, ["Minimalist black basalt monolith with brass shadow reveal"]),
    ("wc_reception_desk", lambda: build_wc_furniture("wc_reception_desk"), "furniture", 800, ["Clean white-cube gallery desk with pale ash top"]),
    ("wc_sculpture_arch", lambda: build_wc_furniture("wc_sculpture_arch"), "furniture", 1200, ["Minimalist concrete ring arch sculpture"]),
    ("wc_glass_vitrine", lambda: build_wc_furniture("wc_glass_vitrine"), "furniture", 1200, ["Black steel & plaster minimalist gallery vitrine with terracotta study"]),
    ("wc_sound_cone", lambda: build_wc_furniture("wc_sound_cone"), "furniture", 1200, ["Brushed steel acoustic gallery sculpture on concrete plinth"]),
    ("wc_partition_bench", lambda: build_wc_furniture("wc_partition_bench"), "furniture", 1000, ["Ash & saddle-leather gallery viewing bench"]),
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
            f"[WC-P2] {asset_id:22s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
