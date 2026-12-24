"""
Phase 9 B5 Parametric Architectural & Prop Recipe Library for Blender 5.3.

Implements all 12 reusable parametric builders (R1..R12) from Part B, Section B5.
Every form uses true revolved/swept/beveled profiles (zero raw unbeveled cubes,
cylinders, or spheres) and applies smooth shading with crisp architectural creases.
"""

from __future__ import annotations

import math
import random
from typing import Sequence

import bmesh
import bpy
from mathutils import Matrix, Vector

from phase9_lib.materials import get_material


# ── Core Geometry Helpers ─────────────────────────────────────────────────────


def _ensure_collection(name: str = "SceneCollection") -> bpy.types.Collection:
    return bpy.context.scene.collection


def _link(obj: bpy.types.Object) -> bpy.types.Object:
    if obj.name not in bpy.context.scene.collection.objects:
        bpy.context.scene.collection.objects.link(obj)
    return obj


def _assign_mat(obj: bpy.types.Object, mat: bpy.types.Material | None) -> None:
    if mat is None or obj.type != "MESH":
        return
    if len(obj.data.materials) == 0:
        obj.data.materials.append(mat)
    else:
        obj.data.materials[0] = mat


def set_smooth(obj: bpy.types.Object, angle_deg: float = 35.0) -> bpy.types.Object:
    if obj.type != "MESH":
        return obj
    mesh = obj.data
    n_polys = len(mesh.polygons)
    if n_polys > 0:
        mesh.polygons.foreach_set("use_smooth", [True] * n_polys)
    mesh.update()
    # Clean architectural normal creases via Edge Split modifier when sharp edges matter
    if angle_deg < 89.0:
        mod = obj.modifiers.get("Phase9EdgeSplit") or obj.modifiers.new("Phase9EdgeSplit", "EDGE_SPLIT")
        mod.split_angle = math.radians(angle_deg)
        mod.use_edge_angle = True
        mod.use_edge_sharp = True
    return obj


def apply_modifiers(obj: bpy.types.Object) -> bpy.types.Object:
    if obj.type != "MESH" or not obj.modifiers:
        return obj
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        try:
            bpy.ops.object.modifier_apply(modifier=mod.name)
        except Exception:
            pass
    return obj


def bevel_object(
    obj: bpy.types.Object,
    width: float = 0.008,
    segments: int = 2,
    angle_deg: float = 30.0,
) -> bpy.types.Object:
    if obj.type != "MESH":
        return obj
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle_deg)
    mod.harden_normals = False
    apply_modifiers(obj)
    return obj


def make_beveled_box(
    name: str,
    size: tuple[float, float, float],
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    bevel: float = 0.008,
    segments: int = 2,
    mat: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((size[0], size[1], size[2], 1.0)))
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    _link(obj)
    if bevel > 0.0:
        b = min(bevel, min(size) * 0.28)
        bevel_object(obj, width=b, segments=segments)
    _assign_mat(obj, mat)
    set_smooth(obj, 40.0)
    return obj


def revolve_profile(
    name: str,
    points_rz: Sequence[tuple[float, float]],
    segments: int = 48,
    mat: bpy.types.Material | None = None,
    cap_bottom: bool = False,
    cap_top: bool = False,
    angle_rad: float = math.tau,
) -> bpy.types.Object:
    """Revolves an (radius, z) profile around the Z axis cleanly using bmesh.spin."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    verts = [bm.verts.new((max(0.0, float(r)), 0.0, float(z))) for r, z in points_rz]
    edges = []
    for i in range(len(verts) - 1):
        edges.append(bm.edges.new((verts[i], verts[i + 1])))

    geom = list(verts) + edges
    bmesh.ops.spin(
        bm,
        geom=geom,
        cent=(0.0, 0.0, 0.0),
        axis=(0.0, 0.0, 1.0),
        angle=angle_rad,
        steps=segments,
        use_merge=(abs(angle_rad - math.tau) < 1e-4),
    )
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    if cap_bottom and points_rz[0][0] > 1e-4:
        bot_z = points_rz[0][1]
        bot_verts = [v for v in bm.verts if abs(v.co.z - bot_z) < 1e-3]
        if len(bot_verts) >= 3:
            try:
                bmesh.ops.contextual_create(bm, geom=bot_verts)
            except Exception:
                pass
    if cap_top and points_rz[-1][0] > 1e-4:
        top_z = points_rz[-1][1]
        top_verts = [v for v in bm.verts if abs(v.co.z - top_z) < 1e-3]
        if len(top_verts) >= 3:
            try:
                bmesh.ops.contextual_create(bm, geom=top_verts)
            except Exception:
                pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    _link(obj)
    _assign_mat(obj, mat)
    set_smooth(obj, 42.0)
    return obj


def sweep_profile_along_curve(
    name: str,
    path_pts: Sequence[tuple[float, float, float]],
    profile_pts: Sequence[tuple[float, float]],
    closed_profile: bool = True,
    mat: bpy.types.Material | None = None,
    resolution: int = 8,
) -> bpy.types.Object:
    """Sweeps a 2D cross-section profile along a 3D poly/bezier curve into a clean mesh."""
    prof_curve = bpy.data.curves.new(f"{name}_prof", type="CURVE")
    prof_curve.dimensions = "2D"
    p_spline = prof_curve.splines.new("POLY")
    p_spline.points.add(len(profile_pts) - 1)
    for i, (px, py) in enumerate(profile_pts):
        p_spline.points[i].co = (px, py, 0.0, 1.0)
    p_spline.use_cyclic_u = closed_profile
    prof_obj = bpy.data.objects.new(f"{name}_prof_obj", prof_curve)
    _link(prof_obj)

    path_curve = bpy.data.curves.new(f"{name}_path", type="CURVE")
    path_curve.dimensions = "3D"
    path_curve.resolution_u = resolution
    path_curve.bevel_mode = "OBJECT"
    path_curve.bevel_object = prof_obj
    path_curve.use_fill_caps = True
    s_spline = path_curve.splines.new("POLY")
    s_spline.points.add(len(path_pts) - 1)
    for i, (x, y, z) in enumerate(path_pts):
        s_spline.points[i].co = (x, y, z, 1.0)
    path_obj = bpy.data.objects.new(name, path_curve)
    _link(path_obj)

    bpy.ops.object.select_all(action="DESELECT")
    path_obj.select_set(True)
    bpy.context.view_layer.objects.active = path_obj
    bpy.ops.object.convert(target="MESH")
    mesh_obj = bpy.context.active_object
    mesh_obj.name = name

    bpy.data.objects.remove(prof_obj, do_unlink=True)
    bpy.data.curves.remove(prof_curve, do_unlink=True)

    _assign_mat(mesh_obj, mat)
    set_smooth(mesh_obj, 38.0)
    return mesh_obj


def make_tube_along_points(
    name: str,
    points: Sequence[tuple[float, float, float]],
    radii: Sequence[float] | float,
    sides: int = 12,
    mat: bpy.types.Material | None = None,
    use_nurbs: bool = True,
) -> bpy.types.Object:
    curve = bpy.data.curves.new(f"{name}_curve", type="CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 10
    curve.bevel_depth = 1.0
    curve.bevel_resolution = max(2, sides // 4)
    curve.use_fill_caps = True
    sp = curve.splines.new("NURBS" if use_nurbs and len(points) >= 3 else "POLY")
    sp.points.add(len(points) - 1)
    for i, (x, y, z) in enumerate(points):
        sp.points[i].co = (x, y, z, 1.0)
        sp.points[i].radius = radii if isinstance(radii, (int, float)) else radii[i]
    if sp.type == "NURBS":
        sp.use_endpoint_u = True
    obj = bpy.data.objects.new(name, curve)
    _link(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    mesh_obj = bpy.context.active_object
    mesh_obj.name = name
    _assign_mat(mesh_obj, mat)
    set_smooth(mesh_obj, 50.0)
    return mesh_obj


def join_objects(objs: Sequence[bpy.types.Object], name: str) -> bpy.types.Object:
    valid = [o for o in objs if o is not None and o.type == "MESH"]
    if not valid:
        raise ValueError(f"join_objects({name}): no mesh objects provided")
    for o in valid:
        apply_modifiers(o)
    if len(valid) == 1:
        valid[0].name = name
        return valid[0]
    bpy.ops.object.select_all(action="DESELECT")
    for o in valid:
        o.select_set(True)
    bpy.context.view_layer.objects.active = valid[0]
    bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = name
    return joined


# ── R1 Column ─────────────────────────────────────────────────────────────────


def R1_column(
    name: str,
    height: float = 4.4,
    diameter: float | None = None,
    flutes: int = 20,
    order: str = "doric",
    mat_shaft: bpy.types.Material | None = None,
    mat_accent: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mat_shaft = mat_shaft or get_material("M_LIMESTONE")
    mat_accent = mat_accent or mat_shaft
    d = diameter if diameter is not None else height / 8.0
    r = d * 0.5
    parts: list[bpy.types.Object] = []

    plinth_h = max(0.14, height * 0.055)
    base_h = max(0.16, height * 0.055) if order != "doric" else 0.0
    cap_h = max(0.28, height * 0.115)
    abacus_h = max(0.08, height * 0.028)
    shaft_z0 = plinth_h + base_h
    shaft_h = height - shaft_z0 - cap_h - abacus_h

    # Beveled square plinth
    parts.append(make_beveled_box(f"{name}_plinth", (d * 1.38, d * 1.38, plinth_h), (0, 0, plinth_h * 0.5), bevel=0.015, mat=mat_shaft))

    # Attic torus / scotia base (omitted on strict Greek Doric)
    if base_h > 0.0:
        bprof = [
            (r * 1.24, shaft_z0 - base_h),
            (r * 1.30, shaft_z0 - base_h * 0.80),
            (r * 1.18, shaft_z0 - base_h * 0.58),
            (r * 1.07, shaft_z0 - base_h * 0.42),
            (r * 1.19, shaft_z0 - base_h * 0.20),
            (r * 1.06, shaft_z0),
        ]
        parts.append(revolve_profile(f"{name}_base", bprof, segments=32, mat=mat_shaft))

    # Fluted shaft with 2% entasis bulge at 1/3 height
    radial_segs = max(16, flutes * 2)
    z_rings = 10
    mesh = bpy.data.meshes.new(f"{name}_shaft")
    bm = bmesh.new()
    rings = []
    for iz in range(z_rings + 1):
        t = iz / z_rings
        z = shaft_z0 + t * shaft_h
        # Entasis profile: +2% bulge at t=0.33, graceful taper toward top (0.86)
        entasis = 1.0 - 0.14 * (t ** 1.35) + 0.02 * math.sin(min(1.0, t / 0.66) * math.pi)
        ring_verts = []
        for ir in range(radial_segs):
            ang = (ir / radial_segs) * math.tau
            flute_depth = 0.0
            if flutes > 0 and 0.04 < t < 0.96:
                phase = math.cos(ang * flutes)
                flute_depth = -r * 0.065 * max(0.0, -phase)
            rr = r * entasis + flute_depth
            ring_verts.append(bm.verts.new((rr * math.cos(ang), rr * math.sin(ang), z)))
        rings.append(ring_verts)

    for iz in range(z_rings):
        for ir in range(radial_segs):
            ni = (ir + 1) % radial_segs
            bm.faces.new((rings[iz][ir], rings[iz][ni], rings[iz + 1][ni], rings[iz + 1][ir]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    shaft = bpy.data.objects.new(f"{name}_shaft", mesh)
    _link(shaft)
    _assign_mat(shaft, mat_shaft)
    set_smooth(shaft, 32.0 if order == "doric" else 48.0)
    parts.append(shaft)

    # Order-aware capital
    cz0 = shaft_z0 + shaft_h
    r_top = r * 0.86
    if order == "papyrus":
        # Open Egyptian papyrus bell capital with layered petals + 3 binding rings
        cprof = [
            (r_top * 1.06, cz0),
            (r_top * 1.04, cz0 + cap_h * 0.18),
            (r_top * 1.18, cz0 + cap_h * 0.45),
            (r_top * 1.56, cz0 + cap_h * 0.82),
            (r_top * 1.62, cz0 + cap_h * 0.96),
            (r_top * 1.48, cz0 + cap_h),
        ]
        parts.append(revolve_profile(f"{name}_cap", cprof, segments=32, mat=mat_accent, cap_top=True))
        for ring_i in range(3):
            rz = cz0 - 0.04 - ring_i * 0.065
            parts.append(revolve_profile(
                f"{name}_neck_{ring_i}",
                [(r_top * 0.99, rz - 0.022), (r_top * 1.09, rz), (r_top * 0.99, rz + 0.022)],
                segments=28,
                mat=mat_accent,
            ))
    elif order == "ionic":
        cprof = [
            (r_top * 1.05, cz0),
            (r_top * 1.24, cz0 + cap_h * 0.50),
            (r_top * 1.15, cz0 + cap_h),
        ]
        parts.append(revolve_profile(f"{name}_echinus", cprof, segments=28, mat=mat_accent))
        for side_y in (-r_top * 0.92, r_top * 0.92):
            for side_x in (-r_top * 1.08, r_top * 1.08):
                vol_pts = []
                for s in range(20):
                    a = s * (2.5 * math.tau / 19.0)
                    rr = 0.02 + 0.11 * (1.0 - s / 21.0)
                    vol_pts.append((side_x + rr * math.cos(a), side_y, cz0 + cap_h * 0.55 + rr * math.sin(a)))
                parts.append(make_tube_along_points(f"{name}_vol_{side_x:.2f}_{side_y:.2f}", vol_pts, 0.022, sides=8, mat=mat_accent, use_nurbs=False))
    elif order == "corinthian":
        cprof = [
            (r_top * 1.02, cz0),
            (r_top * 1.16, cz0 + cap_h * 0.48),
            (r_top * 1.38, cz0 + cap_h * 0.88),
            (r_top * 1.46, cz0 + cap_h),
        ]
        parts.append(revolve_profile(f"{name}_bell", cprof, segments=24, mat=mat_accent))
        for row_idx, (n_leaf, h_frac, rad_m) in enumerate(((8, 0.35, 1.18), (8, 0.72, 1.34))):
            for li in range(n_leaf):
                ang = (li + row_idx * 0.5) * math.tau / n_leaf
                lx = math.cos(ang) * r_top * rad_m
                ly = math.sin(ang) * r_top * rad_m
                leaf = make_beveled_box(
                    f"{name}_ac_{row_idx}_{li}",
                    (r_top * 0.34, 0.04, cap_h * 0.42),
                    (lx, ly, cz0 + cap_h * h_frac),
                    bevel=0.01,
                    mat=mat_accent,
                )
                leaf.rotation_euler = (math.radians(-16), 0.0, ang + math.pi * 0.5)
                parts.append(leaf)
    else:
        # Greek Doric 3 annulets + echinus cushion
        cprof = [
            (r_top * 1.04, cz0),
            (r_top * 1.08, cz0 + cap_h * 0.14),
            (r_top * 1.02, cz0 + cap_h * 0.22),
            (r_top * 1.09, cz0 + cap_h * 0.30),
            (r_top * 1.38, cz0 + cap_h * 0.88),
            (r_top * 1.40, cz0 + cap_h),
        ]
        parts.append(revolve_profile(f"{name}_doric_cap", cprof, segments=32, mat=mat_shaft))

    # Beveled square abacus
    ab_w = r_top * (3.1 if order in ("papyrus", "corinthian") else 2.9)
    parts.append(make_beveled_box(f"{name}_abacus", (ab_w, ab_w, abacus_h), (0, 0, height - abacus_h * 0.5), bevel=0.012, mat=mat_shaft))
    return join_objects(parts, name)


# ── R2 Arch ───────────────────────────────────────────────────────────────────


def R2_arch(
    name: str,
    width: float = 2.4,
    height: float = 3.2,
    depth: float = 0.42,
    style: str = "semicircle",
    mat_stone: bpy.types.Material | None = None,
    mat_accent: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mat_stone = mat_stone or get_material("M_LIMESTONE")
    mat_accent = mat_accent or mat_stone
    hw = width * 0.5
    spring_z = height - hw * 0.95 if style != "pointed" else height - hw * 1.25
    parts: list[bpy.types.Object] = []

    # Threshold + jamb shafts
    parts.append(make_beveled_box(f"{name}_thresh", (width + 0.48, depth + 0.08, 0.06), (0, 0, 0.03), bevel=0.01, mat=mat_stone))
    for sx in (-1.0, 1.0):
        parts.append(make_beveled_box(f"{name}_jamb_{sx}", (0.24, depth, spring_z), (sx * (hw + 0.12), 0, spring_z * 0.5), bevel=0.015, mat=mat_stone))
        parts.append(make_beveled_box(f"{name}_impost_{sx}", (0.32, depth + 0.08, 0.10), (sx * (hw + 0.12), 0, spring_z), bevel=0.012, mat=mat_accent))

    # Build arch curve points in XZ plane
    arch_pts: list[tuple[float, float, float]] = []
    segs = 24
    for i in range(segs + 1):
        t = i / segs
        if style == "pointed":
            if t <= 0.5:
                u = t * 2.0
                ang = u * math.radians(66)
                x = -hw * math.cos(ang) * 0.95 - 0.06 * (1.0 - u)
                z = spring_z + hw * 1.28 * math.sin(ang)
            else:
                u = (1.0 - t) * 2.0
                ang = u * math.radians(66)
                x = hw * math.cos(ang) * 0.95 + 0.06 * (1.0 - u)
                z = spring_z + hw * 1.28 * math.sin(ang)
        elif style in ("horseshoe", "keyhole"):
            ang = math.radians(-22) + t * math.radians(224)
            x = -hw * math.cos(ang)
            z = spring_z + hw * math.sin(ang) * (1.10 if style == "keyhole" else 1.0)
        else:
            ang = t * math.pi
            x = -hw * math.cos(ang)
            z = spring_z + hw * math.sin(ang)
        arch_pts.append((x, 0.0, z))

    # 5-step moulding cross-section swept along curve
    mould = [
        (-0.14, -depth * 0.52),
        (-0.14, depth * 0.52),
        (0.02, depth * 0.56),
        (0.08, depth * 0.48),
        (0.16, depth * 0.44),
        (0.16, -depth * 0.44),
        (0.08, -depth * 0.48),
        (0.02, -depth * 0.56),
    ]
    parts.append(sweep_profile_along_curve(f"{name}_ring", arch_pts, mould, mat=mat_stone, resolution=6))

    # Protruding keystone at apex
    apex_z = max(p[2] for p in arch_pts)
    parts.append(make_beveled_box(f"{name}_keystone", (0.22, depth + 0.14, 0.34), (0, 0, apex_z + 0.06), bevel=0.015, mat=mat_accent))
    return join_objects(parts, name)


# ── R3 Vessel ─────────────────────────────────────────────────────────────────


def R3_vessel(
    name: str,
    profile_rz: Sequence[tuple[float, float]],
    segments: int = 48,
    wall_thickness: float = 0.008,
    handles: bool = True,
    lid: bool = False,
    mat_body: bpy.types.Material | None = None,
    mat_accent: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mat_body = mat_body or get_material("M_PORCELAIN")
    mat_accent = mat_accent or get_material("M_GOLD")
    parts: list[bpy.types.Object] = []

    # Build double-walled closed profile (outer + inner wall 8 mm)
    inner = [(max(0.01, r - wall_thickness), z) for r, z in reversed(profile_rz[1:])]
    full_prof = list(profile_rz) + inner
    parts.append(revolve_profile(f"{name}_body", full_prof, segments=segments, mat=mat_body, cap_bottom=True))

    top_r, top_z = profile_rz[-1]
    mid_idx = int(len(profile_rz) * 0.60)
    mid_r, mid_z = profile_rz[mid_idx]
    max_r = max(r for r, _ in profile_rz)

    # Lip & foot accent rings
    parts.append(revolve_profile(
        f"{name}_lip",
        [(top_r * 0.96, top_z - 0.012), (top_r * 1.07, top_z), (top_r * 0.96, top_z + 0.012)],
        segments=segments,
        mat=mat_accent,
    ))
    foot_r, foot_z = profile_rz[0]
    parts.append(revolve_profile(
        f"{name}_foot",
        [(foot_r * 0.96, foot_z), (foot_r * 1.05, foot_z + 0.022), (foot_r * 0.96, foot_z + 0.036)],
        segments=segments,
        mat=mat_accent,
    ))

    # Optional beveled Bezier scroll handles
    if handles:
        for sx in (-1.0, 1.0):
            pts = [
                (sx * (mid_r * 0.95), 0.0, mid_z),
                (sx * (max_r * 1.24), 0.0, mid_z + 0.06),
                (sx * (max_r * 1.18), 0.0, top_z - 0.08),
                (sx * (top_r * 0.98), 0.0, top_z - 0.04),
            ]
            parts.append(make_tube_along_points(f"{name}_hdl_{sx}", pts, [0.018, 0.016, 0.015, 0.018], sides=10, mat=mat_accent))

    # Optional domed lid with finial
    if lid:
        lprof = [
            (top_r * 0.94, top_z + 0.004),
            (top_r * 1.03, top_z + 0.022),
            (top_r * 0.72, top_z + 0.068),
            (top_r * 0.25, top_z + 0.098),
            (0.034, top_z + 0.125),
            (0.042, top_z + 0.155),
            (0.008, top_z + 0.188),
        ]
        parts.append(revolve_profile(f"{name}_lid", lprof, segments=32, mat=mat_accent, cap_top=True))

    return join_objects(parts, name)


# ── R4 Plinth ─────────────────────────────────────────────────────────────────


def R4_plinth(
    name: str,
    width: float = 0.68,
    depth: float = 0.68,
    height: float = 0.95,
    mat_body: bpy.types.Material | None = None,
    mat_accent: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mat_body = mat_body or get_material("M_MARBLE_WHITE")
    mat_accent = mat_accent or mat_body
    parts: list[bpy.types.Object] = []

    base_h = height * 0.14
    cap_h = height * 0.12
    die_h = height - base_h - cap_h

    # Stepped beveled base
    parts.append(make_beveled_box(f"{name}_b1", (width * 1.14, depth * 1.14, base_h * 0.55), (0, 0, base_h * 0.275), bevel=0.012, mat=mat_body))
    parts.append(make_beveled_box(f"{name}_b2", (width * 1.06, depth * 1.06, base_h * 0.45), (0, 0, base_h * 0.775), bevel=0.012, mat=mat_accent))

    # Central die with recessed framed trim strips on all 4 sides
    die_cz = base_h + die_h * 0.5
    parts.append(make_beveled_box(f"{name}_die", (width * 0.92, depth * 0.92, die_h), (0, 0, die_cz), bevel=0.01, mat=mat_body))
    frame_t = 0.032
    frame_d = 0.018
    pw = width * 0.76
    pd = depth * 0.76
    ph = die_h * 0.76
    for side in range(4):
        ang = side * math.pi * 0.5
        nx, ny = math.cos(ang), math.sin(ang)
        dist = (width if side % 2 == 0 else depth) * 0.46 + frame_d * 0.35
        span = depth * 0.72 if side % 2 == 0 else width * 0.72
        for hz in (-ph * 0.5, ph * 0.5):
            bar = make_beveled_box(f"{name}_pfh_{side}_{hz:.2f}", (frame_d, span, frame_t), (nx * dist, ny * dist, die_cz + hz), bevel=0.004, mat=mat_accent)
            bar.rotation_euler = (0, 0, ang)
            parts.append(bar)
        for hs in (-span * 0.5, span * 0.5):
            bx = nx * dist - ny * hs
            by = ny * dist + nx * hs
            bar = make_beveled_box(f"{name}_pfv_{side}_{hs:.2f}", (frame_d, frame_t, ph), (bx, by, die_cz), bevel=0.004, mat=mat_accent)
            bar.rotation_euler = (0, 0, ang)
            parts.append(bar)

    # Stepped cap moulding
    parts.append(make_beveled_box(f"{name}_c1", (width * 1.05, depth * 1.05, cap_h * 0.45), (0, 0, base_h + die_h + cap_h * 0.225), bevel=0.01, mat=mat_accent))
    parts.append(make_beveled_box(f"{name}_c2", (width * 1.12, depth * 1.12, cap_h * 0.55), (0, 0, height - cap_h * 0.275), bevel=0.012, mat=mat_body))
    return join_objects(parts, name)


# ── R5 Bench ──────────────────────────────────────────────────────────────────


def R5_bench(
    name: str,
    width: float = 1.6,
    depth: float = 0.55,
    height: float = 0.48,
    legs_style: str = "turned",
    buttons: tuple[int, int] = (6, 3),
    mat_frame: bpy.types.Material | None = None,
    mat_cushion: bpy.types.Material | None = None,
    mat_accent: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mat_frame = mat_frame or get_material("M_WALNUT")
    mat_cushion = mat_cushion or get_material("M_VELVET_RED")
    mat_accent = mat_accent or get_material("M_BRASS")
    parts: list[bpy.types.Object] = []

    cush_h = 0.13
    rail_h = 0.08
    leg_h = height - cush_h - rail_h * 0.5

    # Apron frame rails
    parts.append(make_beveled_box(f"{name}_apron", (width - 0.08, depth - 0.08, rail_h), (0, 0, leg_h + 0.02), bevel=0.008, mat=mat_frame))

    # Turned legs with brass caster ferrules
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            lx = sx * (width * 0.5 - 0.11)
            ly = sy * (depth * 0.5 - 0.09)
            lprof = [
                (0.018, 0.0), (0.026, 0.04), (0.022, 0.10), (0.036, 0.18),
                (0.024, 0.25), (0.038, leg_h), (0.032, leg_h + 0.02),
            ]
            leg = revolve_profile(f"{name}_leg_{sx}_{sy}", lprof, segments=20, mat=mat_frame, cap_bottom=True)
            leg.location = (lx, ly, 0.0)
            parts.append(leg)
            foot = revolve_profile(f"{name}_fer_{sx}_{sy}", [(0.019, 0.0), (0.026, 0.045)], segments=16, mat=mat_accent, cap_bottom=True)
            foot.location = (lx, ly, 0.0)
            parts.append(foot)

    # Subdivided tufted cushion with dimples
    mesh = bpy.data.meshes.new(f"{name}_cushion")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((width, depth, cush_h, 1.0)))
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=6, use_grid_fill=True)
    nx, ny = buttons
    for v in bm.verts:
        if v.co.z > 0.0:
            # Gentle pillow dome
            dx = v.co.x / (width * 0.5)
            dy = v.co.y / (depth * 0.5)
            dome = max(0.0, 1.0 - 0.35 * (dx * dx + dy * dy))
            v.co.z += 0.028 * dome
            # Tuft button dimples
            for bi in range(nx):
                bx = ((bi + 0.5) / nx - 0.5) * (width * 0.78)
                for bj in range(ny):
                    by = ((bj + 0.5) / ny - 0.5) * (depth * 0.66)
                    d = math.hypot(v.co.x - bx, v.co.y - by)
                    if d < 0.08:
                        v.co.z -= 0.022 * math.cos(d / 0.08 * math.pi * 0.5)
        else:
            v.co.z *= 0.75
    bm.to_mesh(mesh)
    bm.free()
    cush = bpy.data.objects.new(f"{name}_cushion", mesh)
    cush.location = (0, 0, height - cush_h * 0.55)
    _link(cush)
    _assign_mat(cush, mat_cushion)
    set_smooth(cush, 55.0)
    parts.append(cush)
    return join_objects(parts, name)


# ── R6 Lantern ────────────────────────────────────────────────────────────────


def R6_lantern(
    name: str,
    width: float = 0.34,
    height: float = 0.58,
    chain_links: int = 6,
    mat_frame: bpy.types.Material | None = None,
    mat_glow: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mat_frame = mat_frame or get_material("M_BRASS")
    mat_glow = mat_glow or get_material("M_GLASS_COLOR", base_hex="#FFD996")
    parts: list[bpy.types.Object] = []
    hw = width * 0.5

    # Dome cap + bottom finial
    cap = revolve_profile(f"{name}_cap", [(hw * 1.15, height * 0.68), (hw * 0.72, height * 0.85), (0.04, height * 0.96), (0.015, height)], segments=12, mat=mat_frame, cap_top=True)
    bot = revolve_profile(f"{name}_bot", [(0.012, 0.0), (0.032, 0.06), (hw * 0.95, 0.14), (hw * 1.08, 0.18)], segments=12, mat=mat_frame)
    parts.extend([cap, bot])

    # 6 corner ribs forming pierced cage
    for i in range(6):
        ang = i * math.tau / 6.0
        parts.append(make_tube_along_points(
            f"{name}_rib_{i}",
            [(math.cos(ang) * hw * 0.85, math.sin(ang) * hw * 0.85, 0.16),
             (math.cos(ang) * hw * 1.02, math.sin(ang) * hw * 1.02, height * 0.42),
             (math.cos(ang) * hw * 0.96, math.sin(ang) * hw * 0.96, height * 0.70)],
            0.012, sides=6, mat=mat_frame,
        ))
    # Inner emissive glass core
    glow = revolve_profile(f"{name}_glow", [(hw * 0.48, 0.20), (hw * 0.58, height * 0.44), (hw * 0.42, height * 0.65)], segments=12, mat=mat_glow, cap_bottom=True, cap_top=True)
    parts.append(glow)

    # Interlocking torus chain links
    for li in range(chain_links):
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.022, minor_radius=0.005,
            major_segments=12, minor_segments=6,
            location=(0, 0, height + 0.02 + li * 0.032),
            rotation=(math.pi * 0.5, 0, (li % 2) * math.pi * 0.5),
        )
        lnk = bpy.context.active_object
        lnk.name = f"{name}_link_{li}"
        _assign_mat(lnk, mat_frame)
        set_smooth(lnk, 60.0)
        parts.append(lnk)

    return join_objects(parts, name)


# ── R7 Frame ──────────────────────────────────────────────────────────────────


def R7_frame(
    name: str,
    width: float = 1.1,
    height: float = 0.85,
    moulding_width: float = 0.10,
    steps: int = 4,
    style: str = "ornate",
    mat_outer: bpy.types.Material | None = None,
    mat_liner: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mat_outer = mat_outer or get_material("M_GOLD")
    mat_liner = mat_liner or get_material("M_LINEN")
    parts: list[bpy.types.Object] = []
    hw, hh = width * 0.5, height * 0.5
    mw = moulding_width

    # 4-step mitered moulding rails
    for si in range(steps):
        frac = si / max(1, steps - 1)
        thick = mw * (1.0 - frac * 0.65)
        depth = 0.04 + frac * 0.028
        inset = mw * frac * 0.35
        # Top / bottom
        for sy in (-1.0, 1.0):
            parts.append(make_beveled_box(
                f"{name}_tb_{si}_{sy}",
                (width - inset * 2.0, thick * 0.45, depth),
                (0, sy * (hh - inset - thick * 0.22), depth * 0.5),
                bevel=0.004,
                mat=mat_outer if si < steps - 1 else mat_liner,
            ))
        # Left / right
        for sx in (-1.0, 1.0):
            parts.append(make_beveled_box(
                f"{name}_lr_{si}_{sx}",
                (thick * 0.45, height - inset * 2.0, depth),
                (sx * (hw - inset - thick * 0.22), 0, depth * 0.5),
                bevel=0.004,
                mat=mat_outer if si < steps - 1 else mat_liner,
            ))

    # Corner medallions for ornate/carved styles
    if style in ("ornate", "cavetto", "tabernacle"):
        for sx in (-1.0, 1.0):
            for sy in (-1.0, 1.0):
                parts.append(make_beveled_box(
                    f"{name}_crn_{sx}_{sy}",
                    (mw * 0.95, mw * 0.95, 0.075),
                    (sx * (hw - mw * 0.35), sy * (hh - mw * 0.35), 0.038),
                    bevel=0.012,
                    mat=mat_outer,
                ))
    # Dark recessed backing plane
    parts.append(make_beveled_box(f"{name}_back", (width - mw * 0.5, height - mw * 0.5, 0.014), (0, 0, 0.007), bevel=0.002, mat=get_material("M_EBONY")))
    return join_objects(parts, name)


# ── R8 Fountain ───────────────────────────────────────────────────────────────


def R8_fountain(
    name: str,
    diameter: float = 2.2,
    height: float = 1.35,
    sides: int = 8,
    mat_stone: bpy.types.Material | None = None,
    mat_water: bpy.types.Material | None = None,
    mat_accent: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mat_stone = mat_stone or get_material("M_MARBLE_WHITE")
    mat_water = mat_water or get_material("M_WATER")
    mat_accent = mat_accent or mat_stone
    r = diameter * 0.5
    parts: list[bpy.types.Object] = []

    bprof = [
        (r * 1.08, 0.0), (r * 1.08, 0.14), (r * 0.96, 0.16), (r * 0.98, 0.52),
        (r * 1.06, 0.58), (r * 0.90, 0.60), (r * 0.84, 0.22), (0.04, 0.22),
    ]
    parts.append(revolve_profile(f"{name}_basin", bprof, segments=sides, mat=mat_stone, cap_bottom=True))

    sprof = [
        (0.28, 0.20), (0.20, 0.34), (0.14, 0.64), (0.18, 0.82),
        (0.54, 0.96), (0.60, 1.04), (0.48, 1.05), (0.12, 0.92),
        (0.09, height - 0.08), (0.15, height - 0.02), (0.02, height),
    ]
    parts.append(revolve_profile(f"{name}_stem", sprof, segments=24, mat=mat_accent, cap_top=True))

    # Translucent water discs
    w_bot = revolve_profile(f"{name}_wbot", [(0.02, 0.48), (r * 0.84, 0.48)], segments=sides, mat=mat_water)
    w_top = revolve_profile(f"{name}_wtop", [(0.02, 0.99), (0.49, 0.99)], segments=16, mat=mat_water)
    parts.extend([w_bot, w_top])

    # 3 falling arched stream ribbons
    for si in range(3):
        ang = si * math.tau / 3.0
        pts = [
            (math.cos(ang) * 0.52, math.sin(ang) * 0.52, 0.98),
            (math.cos(ang) * 0.66, math.sin(ang) * 0.66, 0.78),
            (math.cos(ang) * 0.74, math.sin(ang) * 0.74, 0.48),
        ]
        parts.append(make_tube_along_points(f"{name}_strm_{si}", pts, 0.018, sides=6, mat=mat_water))
    return join_objects(parts, name)


# ── R9 Tree ───────────────────────────────────────────────────────────────────


def R9_tree(
    name: str,
    height: float = 3.2,
    trunk_radius: float = 0.14,
    crown_radius: float = 1.1,
    seed: int = 1,
    mat_bark: bpy.types.Material | None = None,
    mat_foliage: bpy.types.Material | None = None,
    mat_pot: bpy.types.Material | None = None,
) -> bpy.types.Object:
    rng = random.Random(seed)
    mat_bark = mat_bark or get_material("M_CEDAR")
    mat_foliage = mat_foliage or get_material("M_FOLIAGE")
    parts: list[bpy.types.Object] = []
    base_z = 0.0

    if mat_pot is not None:
        pot_h = max(0.45, height * 0.18)
        pr = trunk_radius * 2.4
        pprof = [(pr * 0.78, 0.0), (pr * 0.98, pot_h * 0.85), (pr * 1.10, pot_h * 0.94), (pr * 0.95, pot_h), (pr * 0.80, pot_h * 0.82)]
        parts.append(revolve_profile(f"{name}_pot", pprof, segments=20, mat=mat_pot, cap_bottom=True))
        base_z = pot_h * 0.80

    # Tapered gently curving trunk
    trunk_pts = [
        (0.0, 0.0, base_z),
        (rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08), base_z + height * 0.30),
        (rng.uniform(-0.14, 0.14), rng.uniform(-0.14, 0.14), base_z + height * 0.62),
        (rng.uniform(-0.08, 0.08), rng.uniform(-0.08, 0.08), base_z + height * 0.82),
    ]
    parts.append(make_tube_along_points(f"{name}_trunk", trunk_pts, [trunk_radius * 1.35, trunk_radius * 0.95, trunk_radius * 0.65, trunk_radius * 0.32], sides=10, mat=mat_bark))

    # Primary branches + clustered faceted foliage cards
    top = Vector(trunk_pts[-1])
    for bi in range(6):
        ang = (bi / 6.0) * math.tau + rng.uniform(-0.25, 0.25)
        reach = crown_radius * rng.uniform(0.65, 1.05)
        b_end = top + Vector((math.cos(ang) * reach, math.sin(ang) * reach, rng.uniform(0.15, 0.55)))
        b_mid = (top + b_end) * 0.5 + Vector((0, 0, rng.uniform(0.08, 0.22)))
        parts.append(make_tube_along_points(f"{name}_br_{bi}", [tuple(top - Vector((0, 0, 0.18))), tuple(b_mid), tuple(b_end)], [trunk_radius * 0.42, trunk_radius * 0.26, trunk_radius * 0.10], sides=6, mat=mat_bark))
        # Clustered organic leaf pads (flattened beveled poly cards, not raw spheres)
        for ci in range(4):
            off = Vector((rng.uniform(-0.32, 0.32), rng.uniform(-0.32, 0.32), rng.uniform(-0.12, 0.24)))
            card = make_beveled_box(
                f"{name}_lf_{bi}_{ci}",
                (rng.uniform(0.36, 0.58), rng.uniform(0.28, 0.48), rng.uniform(0.08, 0.15)),
                tuple(b_end + off),
                bevel=0.03,
                segments=1,
                mat=mat_foliage,
            )
            card.rotation_euler = (rng.uniform(-0.45, 0.45), rng.uniform(-0.45, 0.45), rng.uniform(0, math.tau))
            parts.append(card)
    return join_objects(parts, name)


# ── R10 Textile ───────────────────────────────────────────────────────────────


def R10_textile(
    name: str,
    width: float = 1.8,
    depth: float = 1.2,
    thickness: float = 0.014,
    tassels: bool = True,
    mat_fabric: bpy.types.Material | None = None,
    mat_accent: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mat_fabric = mat_fabric or get_material("M_VELVET_RED")
    mat_accent = mat_accent or get_material("M_GOLD")
    parts: list[bpy.types.Object] = []

    mesh = bpy.data.meshes.new(f"{name}_cloth")
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((width, depth, thickness, 1.0)))
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=6, use_grid_fill=True)
    for v in bm.verts:
        v.co.z += 0.004 * math.sin(v.co.x * 5.2) * math.cos(v.co.y * 4.4)
    bm.to_mesh(mesh)
    bm.free()
    rug = bpy.data.objects.new(f"{name}_cloth", mesh)
    rug.location = (0, 0, thickness * 0.5)
    _link(rug)
    _assign_mat(rug, mat_fabric)
    set_smooth(rug, 50.0)
    parts.append(rug)

    if tassels:
        n_t = max(6, int(depth / 0.12))
        for sx in (-1.0, 1.0):
            for i in range(n_t):
                ty = ((i + 0.5) / n_t - 0.5) * (depth * 0.92)
                parts.append(make_beveled_box(
                    f"{name}_tas_{sx}_{i}",
                    (0.065, 0.014, 0.008),
                    (sx * (width * 0.5 + 0.032), ty, 0.005),
                    bevel=0.002,
                    mat=mat_accent,
                ))
    return join_objects(parts, name)


# ── R11 Moulding Set ──────────────────────────────────────────────────────────


def R11_moulding_set(
    name: str,
    length: float = 3.0,
    height: float = 0.18,
    depth: float = 0.10,
    profile_kind: str = "cornice",
    mat: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mat = mat or get_material("M_LIMESTONE")
    parts: list[bpy.types.Object] = []
    if profile_kind == "baseboard":
        prof = [(0, 0), (depth * 0.55, 0), (depth * 0.55, height * 0.65), (depth * 0.35, height * 0.85), (depth * 0.18, height), (0, height)]
    elif profile_kind == "dado":
        prof = [(0, 0), (depth * 0.6, height * 0.18), (depth, height * 0.5), (depth * 0.72, height * 0.82), (0, height)]
    else:
        prof = [(0, 0), (depth * 0.25, 0), (depth * 0.35, height * 0.28), (depth * 0.68, height * 0.55), (depth, height * 0.82), (depth, height), (0, height)]

    pts = [(-length * 0.5, 0.0, 0.0), (length * 0.5, 0.0, 0.0)]
    parts.append(sweep_profile_along_curve(f"{name}_rail", pts, prof, mat=mat, resolution=2))
    if profile_kind == "cornice":
        n_d = max(4, int(length / 0.16))
        for i in range(n_d):
            dx = ((i + 0.5) / n_d - 0.5) * length
            parts.append(make_beveled_box(f"{name}_den_{i}", (0.06, depth * 0.42, 0.08), (dx, depth * 0.30, height * 0.32), bevel=0.004, mat=mat))
    return join_objects(parts, name)


# ── R12 Relief Panel ──────────────────────────────────────────────────────────


def R12_relief_panel(
    name: str,
    width: float = 1.0,
    height: float = 0.6,
    motif: str = "lotus_frieze",
    relief_depth: float = 0.028,
    mat_base: bpy.types.Material | None = None,
    mat_relief: bpy.types.Material | None = None,
) -> bpy.types.Object:
    mat_base = mat_base or get_material("M_SANDSTONE")
    mat_relief = mat_relief or get_material("M_GOLD")
    parts: list[bpy.types.Object] = []

    parts.append(make_beveled_box(f"{name}_slab", (width, 0.05, height), (0, 0, height * 0.5), bevel=0.008, mat=mat_base))

    if motif == "lotus_frieze":
        n = max(3, int(width / 0.24))
        for i in range(n):
            cx = ((i + 0.5) / n - 0.5) * (width * 0.88)
            # Stylized lotus calyx (3 angled beveled petals)
            for ang_deg, dx in ((-24, -0.042), (0, 0.0), (24, 0.042)):
                pet = make_beveled_box(
                    f"{name}_lot_{i}_{ang_deg}",
                    (0.036, relief_depth, height * 0.48),
                    (cx + dx, -0.025 - relief_depth * 0.4, height * 0.44),
                    bevel=0.006,
                    mat=mat_relief,
                )
                pet.rotation_euler = (0.0, math.radians(ang_deg), 0.0)
                parts.append(pet)
            # Sun disc accent above
            disc = revolve_profile(
                f"{name}_disc_{i}",
                [(0.005, 0.0), (0.038, 0.0), (0.038, relief_depth), (0.005, relief_depth)],
                segments=16, mat=mat_relief, cap_bottom=True, cap_top=True,
            )
            disc.rotation_euler = (math.pi * 0.5, 0, 0)
            disc.location = (cx, -0.024, height * 0.80)
            parts.append(disc)
    else:
        # Geometric rosette / star relief
        n_petals = 8 if motif == "star_girih" else 12
        for pi in range(n_petals):
            ang = pi * math.tau / n_petals
            pet = make_beveled_box(
                f"{name}_ros_{pi}",
                (0.04, relief_depth, height * 0.34),
                (math.cos(ang) * height * 0.20, -0.025 - relief_depth * 0.4, height * 0.5 + math.sin(ang) * height * 0.20),
                bevel=0.006,
                mat=mat_relief,
            )
            pet.rotation_euler = (0, ang + math.pi * 0.5, 0)
            parts.append(pet)

    return join_objects(parts, name)
