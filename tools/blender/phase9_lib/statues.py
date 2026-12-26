"""
Phase 9 B2 Anatomical Statue & Organic Form Library for Blender 5.3.

Provides sculpted, anatomically proportioned building blocks (never raw tubes or spheres)
for original statues, guardian kings, sphinxes, cats, lions, and draped figures when no
verified CC0 museum scan matches the cultural requirement.
"""

from __future__ import annotations

import math
from typing import Sequence

import bmesh
import bpy
from mathutils import Matrix, Vector

from phase9_lib.materials import get_material
from phase9_lib.recipes import _assign_mat, _link, join_objects, make_beveled_box, set_smooth


def build_sculpted_limb(
    name: str,
    points: Sequence[tuple[float, float, float]],
    radii_xy: Sequence[tuple[float, float]],
    segments: int = 16,
    mat: bpy.types.Material | None = None,
    cap_ends: bool = True,
) -> bpy.types.Object:
    """Lofts an anatomical elliptical cross-section along a 3D spine with muscle swells."""
    if len(points) < 2 or len(points) != len(radii_xy):
        raise ValueError(f"build_sculpted_limb({name}): points and radii_xy must match len >= 2")
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []

    for i, (pt, (rx, ry)) in enumerate(zip(points, radii_xy)):
        p = Vector(pt)
        if i == 0:
            tangent = (Vector(points[1]) - p).normalized()
        elif i == len(points) - 1:
            tangent = (p - Vector(points[-2])).normalized()
        else:
            tangent = (Vector(points[i + 1]) - Vector(points[i - 1])).normalized()
        if tangent.length < 1e-6:
            tangent = Vector((0, 0, 1))
        up_ref = Vector((0, 1, 0)) if abs(tangent.y) < 0.9 else Vector((1, 0, 0))
        right = tangent.cross(up_ref).normalized()
        fwd = right.cross(tangent).normalized()

        ring = []
        for s in range(segments):
            ang = (s / segments) * math.tau
            offset = right * (math.cos(ang) * rx) + fwd * (math.sin(ang) * ry)
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segments):
            ns = (s + 1) % segments
            bm.faces.new((r0[s], r0[ns], r1[ns], r1[s]))

    if cap_ends:
        try:
            bm.faces.new(list(reversed(rings[0])))
            bm.faces.new(rings[-1])
        except ValueError:
            pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    _link(obj)
    _assign_mat(obj, mat)
    set_smooth(obj, 60.0)
    return obj


def build_human_head(
    name: str,
    head_h: float = 0.24,
    mat: bpy.types.Material | None = None,
    with_neck: bool = True,
) -> bpy.types.Object:
    """Sculpted human head with cranium, cheekbones, brow ridge, nose, eye sockets, lips, ears, and neck."""
    mat = mat or get_material("M_SANDSTONE")
    parts: list[bpy.types.Object] = []
    s = head_h / 0.24

    # Cranium + tapered jaw built as subdivided deformed anatomical oval
    mesh = bpy.data.meshes.new(f"{name}_cran")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=18, radius=1.0)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # Elongate vertically (cranium taller than wide), slightly deeper front-to-back
        x *= 0.088 * s
        y *= 0.106 * s
        z *= 0.122 * s
        # Taper jaw below cheekbones (z < 0)
        if z < 0.0:
            t = min(1.0, abs(z) / (0.122 * s))
            x *= 1.0 - 0.34 * (t ** 1.4)
            if y < 0.0:  # Chin forward slightly, jaw sharper
                y *= 1.0 - 0.16 * (t ** 1.6)
        # Flatten face plane softly (-Y is front)
        if y < -0.02 * s:
            y *= 0.90
        # Subtle brow ridge & eye socket hollows
        if -0.01 * s < z < 0.04 * s and y < -0.04 * s:
            if z > 0.02 * s:
                y -= 0.012 * s * math.exp(-((x / (0.055 * s)) ** 2))
            else:
                eye_d = min(abs(x - 0.032 * s), abs(x + 0.032 * s))
                y += 0.014 * s * math.exp(-((eye_d / (0.020 * s)) ** 2))
        # Subtle cheekbones
        if -0.035 * s < z < 0.01 * s and y < -0.02 * s and abs(x) > 0.038 * s:
            y -= 0.008 * s * math.exp(-(((abs(x) - 0.056 * s) / (0.020 * s)) ** 2))
        # Lips contour
        if -0.072 * s < z < -0.044 * s and y < -0.05 * s and abs(x) < 0.030 * s:
            y -= 0.010 * s * math.exp(-((x / (0.022 * s)) ** 2))
        v.co = Vector((x, y, z + 0.12 * s))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    head = bpy.data.objects.new(f"{name}_cran", mesh)
    _link(head)
    _assign_mat(head, mat)
    set_smooth(head, 65.0)
    parts.append(head)

    # Sculpted nose bridge & tip (-Y forward)
    nose = build_sculpted_limb(
        f"{name}_nose",
        [(0, -0.088 * s, 0.145 * s), (0, -0.106 * s, 0.105 * s), (0, -0.112 * s, 0.088 * s), (0, -0.095 * s, 0.082 * s)],
        [(0.010 * s, 0.010 * s), (0.014 * s, 0.012 * s), (0.018 * s, 0.014 * s), (0.015 * s, 0.010 * s)],
        segments=10,
        mat=mat,
    )
    parts.append(nose)

    # Ear reliefs on L/R
    for side in (-1.0, 1.0):
        ear = build_sculpted_limb(
            f"{name}_ear_{side}",
            [(side * 0.084 * s, 0.008 * s, 0.078 * s), (side * 0.092 * s, 0.008 * s, 0.110 * s), (side * 0.086 * s, 0.012 * s, 0.135 * s)],
            [(0.007 * s, 0.014 * s), (0.009 * s, 0.020 * s), (0.007 * s, 0.013 * s)],
            segments=8,
            mat=mat,
        )
        parts.append(ear)

    # Neck column
    if with_neck:
        neck = build_sculpted_limb(
            f"{name}_neck",
            [(0, 0.012 * s, -0.065 * s), (0, 0.010 * s, -0.010 * s), (0, 0.006 * s, 0.040 * s)],
            [(0.062 * s, 0.056 * s), (0.052 * s, 0.050 * s), (0.054 * s, 0.052 * s)],
            segments=14,
            mat=mat,
        )
        parts.append(neck)

    return join_objects(parts, name)


def build_human_hand(
    name: str,
    side: float = 1.0,
    pose: str = "flat",
    scale: float = 1.0,
    mat: bpy.types.Material | None = None,
) -> bpy.types.Object:
    """Sculpted hand with palm, separate thumb, and 4 articulated fingers."""
    mat = mat or get_material("M_SANDSTONE")
    parts: list[bpy.types.Object] = []
    s = scale

    # Palm
    parts.append(make_beveled_box(f"{name}_palm", (0.086 * s, 0.098 * s, 0.028 * s), (0, -0.048 * s, 0), bevel=0.009 * s, mat=mat))

    # 4 fingers (slight length & curve taper)
    finger_specs = [(-0.030, 0.072), (-0.010, 0.084), (0.011, 0.078), (0.030, 0.060)]
    curl = -0.012 if pose == "flat" else -0.042
    for fi, (fx, flen) in enumerate(finger_specs):
        pts = [
            (fx * s, -0.090 * s, 0.0),
            (fx * s, -(0.090 + flen * 0.55) * s, curl * 0.35 * s),
            (fx * s, -(0.090 + flen) * s, curl * s),
        ]
        parts.append(build_sculpted_limb(f"{name}_fg_{fi}", pts, [(0.009 * s, 0.008 * s), (0.0085 * s, 0.0075 * s), (0.007 * s, 0.006 * s)], segments=8, mat=mat))

    # Opposable thumb
    tx = -side * 0.044 * s
    t_pts = [
        (tx, -0.028 * s, -0.004 * s),
        (tx - side * 0.018 * s, -0.062 * s, -0.010 * s),
        (tx - side * 0.020 * s, -0.094 * s, -0.016 * s),
    ]
    parts.append(build_sculpted_limb(f"{name}_thumb", t_pts, [(0.012 * s, 0.010 * s), (0.010 * s, 0.009 * s), (0.008 * s, 0.007 * s)], segments=8, mat=mat))
    return join_objects(parts, name)


def build_draped_kilt_or_robe(
    name: str,
    rings_z_rx_ry: Sequence[tuple[float, float, float]],
    pleats: int = 16,
    pleat_depth: float = 0.012,
    mat: bpy.types.Material | None = None,
) -> bpy.types.Object:
    """Fluted pleated kilt or classical drapery skirt wrapping hips/legs."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    segs = max(16, pleats * 2)
    rings = []
    for ri, (z, rx, ry) in enumerate(rings_z_rx_ry):
        ring = []
        for s in range(segs):
            ang = (s / segs) * math.tau
            fold = 1.0 + pleat_depth * math.cos(ang * pleats) / max(0.15, (rx + ry) * 0.5)
            ring.append(bm.verts.new((math.cos(ang) * rx * fold, math.sin(ang) * ry * fold, z)))
        rings.append(ring)

    for i in range(len(rings) - 1):
        for s in range(segs):
            ns = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][ns], rings[i + 1][ns], rings[i + 1][s]))
    bm.faces.new(rings[-1])
    bm.faces.new(list(reversed(rings[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    _link(obj)
    _assign_mat(obj, mat)
    set_smooth(obj, 42.0)
    return obj


def build_feline_body(
    name: str,
    pose: str = "seated",
    scale: float = 1.0,
    mat: bpy.types.Material | None = None,
    include_head: bool = True,
) -> bpy.types.Object:
    """Anatomical seated cat (egy_cat) or couchant sphinx/lion body with muscular chest, haunches, paws & tail."""
    mat = mat or get_material("M_BASALT")
    parts: list[bpy.types.Object] = []
    s = scale

    if pose == "seated":
        # Upright arched cat spine & narrow tapered waist -> proud chest
        spine_pts = [
            (0.0, 0.08 * s, 0.14 * s),
            (0.0, 0.06 * s, 0.28 * s),
            (0.0, 0.00 * s, 0.44 * s),
            (0.0, -0.05 * s, 0.56 * s),
            (0.0, -0.04 * s, 0.68 * s),
        ]
        spine_r = [
            (0.115 * s, 0.125 * s),
            (0.102 * s, 0.108 * s),
            (0.095 * s, 0.102 * s),
            (0.082 * s, 0.088 * s),
            (0.048 * s, 0.052 * s),
        ]
        parts.append(build_sculpted_limb(f"{name}_torso", spine_pts, spine_r, segments=18, mat=mat))

        # Tucked muscular haunches
        for side in (-1.0, 1.0):
            haunch = build_sculpted_limb(
                f"{name}_haunch_{side}",
                [(side * 0.095 * s, 0.11 * s, 0.06 * s), (side * 0.115 * s, 0.08 * s, 0.16 * s), (side * 0.090 * s, 0.06 * s, 0.25 * s)],
                [(0.060 * s, 0.095 * s), (0.072 * s, 0.115 * s), (0.056 * s, 0.082 * s)],
                segments=14, mat=mat,
            )
            parts.append(haunch)
            # Slender upright front legs ending in articulated paws
            leg = build_sculpted_limb(
                f"{name}_fleg_{side}",
                [(side * 0.062 * s, -0.10 * s, 0.03 * s), (side * 0.058 * s, -0.09 * s, 0.25 * s), (side * 0.062 * s, -0.07 * s, 0.48 * s)],
                [(0.028 * s, 0.032 * s), (0.026 * s, 0.030 * s), (0.042 * s, 0.046 * s)],
                segments=12, mat=mat,
            )
            parts.append(leg)
            paw = make_beveled_box(f"{name}_paw_{side}", (0.062 * s, 0.086 * s, 0.034 * s), (side * 0.062 * s, -0.125 * s, 0.017 * s), bevel=0.012 * s, mat=mat)
            parts.append(paw)

        # Curled tail wrapping neatly around right haunch
        tail_pts = [
            (0.0, 0.18 * s, 0.05 * s),
            (0.14 * s, 0.20 * s, 0.032 * s),
            (0.18 * s, 0.06 * s, 0.030 * s),
            (0.13 * s, -0.08 * s, 0.028 * s),
        ]
        parts.append(build_sculpted_limb(f"{name}_tail", tail_pts, [(0.024 * s, 0.024 * s), (0.022 * s, 0.022 * s), (0.018 * s, 0.018 * s), (0.012 * s, 0.012 * s)], segments=10, mat=mat))

        if include_head:
            h_pts = [
                (0.0, -0.03 * s, 0.67 * s),
                (0.0, -0.06 * s, 0.75 * s),
                (0.0, -0.07 * s, 0.80 * s),
            ]
            parts.append(build_sculpted_limb(f"{name}_head", h_pts, [(0.054 * s, 0.062 * s), (0.068 * s, 0.078 * s), (0.050 * s, 0.058 * s)], segments=16, mat=mat))
            # Sculpted cat muzzle
            parts.append(build_sculpted_limb(
                f"{name}_muzzle",
                [(0, -0.11 * s, 0.73 * s), (0, -0.175 * s, 0.72 * s)],
                [(0.038 * s, 0.034 * s), (0.022 * s, 0.020 * s)],
                segments=10, mat=mat,
            ))
            # Tall upright regal Egyptian cat ears
            for side in (-1.0, 1.0):
                ear = build_sculpted_limb(
                    f"{name}_ear_{side}",
                    [(side * 0.046 * s, -0.045 * s, 0.79 * s), (side * 0.058 * s, -0.048 * s, 0.855 * s), (side * 0.060 * s, -0.052 * s, 0.905 * s)],
                    [(0.024 * s, 0.016 * s), (0.016 * s, 0.011 * s), (0.005 * s, 0.004 * s)],
                    segments=8, mat=mat,
                )
                parts.append(ear)
    else:
        # Couchant lion/sphinx body stretching cleanly along Y (-Y = forward)
        spine_pts = [
            (0.0, 0.64 * s, 0.24 * s),
            (0.0, 0.34 * s, 0.28 * s),
            (0.0, 0.00 * s, 0.26 * s),
            (0.0, -0.28 * s, 0.34 * s),
            (0.0, -0.46 * s, 0.48 * s),
        ]
        spine_r = [
            (0.18 * s, 0.19 * s),
            (0.24 * s, 0.22 * s),
            (0.20 * s, 0.19 * s),
            (0.25 * s, 0.26 * s),
            (0.17 * s, 0.18 * s),
        ]
        parts.append(build_sculpted_limb(f"{name}_torso", spine_pts, spine_r, segments=18, mat=mat))

        for side in (-1.0, 1.0):
            # Extended muscular forelegs & clawed paws
            fleg = build_sculpted_limb(
                f"{name}_fleg_{side}",
                [(side * 0.19 * s, -0.26 * s, 0.26 * s), (side * 0.17 * s, -0.48 * s, 0.11 * s), (side * 0.16 * s, -0.78 * s, 0.075 * s)],
                [(0.11 * s, 0.11 * s), (0.08 * s, 0.075 * s), (0.07 * s, 0.06 * s)],
                segments=12, mat=mat,
            )
            parts.append(fleg)
            paw = make_beveled_box(f"{name}_fpaw_{side}", (0.16 * s, 0.18 * s, 0.09 * s), (side * 0.16 * s, -0.84 * s, 0.045 * s), bevel=0.02 * s, mat=mat)
            parts.append(paw)
            for toe in (-0.048, -0.016, 0.016, 0.048):
                parts.append(make_beveled_box(
                    f"{name}_toe_{side}_{toe:.2f}",
                    (0.032 * s, 0.07 * s, 0.058 * s),
                    ((side * 0.16 + toe) * s, -0.92 * s, 0.030 * s),
                    bevel=0.01 * s, mat=mat,
                ))
            # Folded hind haunches
            hleg = build_sculpted_limb(
                f"{name}_hleg_{side}",
                [(side * 0.21 * s, 0.44 * s, 0.22 * s), (side * 0.25 * s, 0.28 * s, 0.12 * s), (side * 0.23 * s, 0.10 * s, 0.06 * s)],
                [(0.14 * s, 0.16 * s), (0.11 * s, 0.10 * s), (0.075 * s, 0.06 * s)],
                segments=12, mat=mat,
            )
            parts.append(hleg)

        # Tail curving beside right flank
        tail_pts = [
            (0.0, 0.72 * s, 0.16 * s),
            (0.24 * s, 0.68 * s, 0.07 * s),
            (0.32 * s, 0.42 * s, 0.05 * s),
            (0.29 * s, 0.16 * s, 0.05 * s),
        ]
        parts.append(build_sculpted_limb(f"{name}_tail", tail_pts, [(0.045 * s, 0.045 * s), (0.04 * s, 0.04 * s), (0.034 * s, 0.034 * s), (0.048 * s, 0.048 * s)], segments=10, mat=mat))

    return join_objects(parts, name)
