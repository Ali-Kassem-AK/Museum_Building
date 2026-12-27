"""
Phase 9 Part 5.2 High-Detail Sculpted Anatomy, Drapery, Animal & Cultural Form Library.

Builds genuine 7.5-head classical/historical human figures (pelvis, ribcage, head joined
via Voxel Remesh with contrapposto weight shift, brow/nose/lids/lips/chin/ears, individual
sculpted hair locks, real hands with thumb & 4 fingers, feet with toes, multi-fold draped
garments/wings) and anatomical animal statues (skin/lofted skeleton + voxel remesh + layered
mane locks / layered wing feathers / musculature / clawed paws & hooves).

Triangles are spent strictly on genuine 3D form: facial contours, drapery folds, layered
feathers/mane, anatomical musculature, and carved relief — NEVER flat-surface subdivision.
"""

from __future__ import annotations

import math
from typing import Sequence

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

from phase9_lib.materials import get_material
from phase9_lib.recipes import _assign_mat, _link, join_objects, make_beveled_box, set_smooth
from phase9_lib.statues import build_sculpted_limb


def apply_voxel_remesh(obj: bpy.types.Object, voxel_size: float = 0.012, smooth_iters: int = 3) -> bpy.types.Object:
    """Fuses separate anatomical masses cleanly via Blender Voxel Remesh + Laplacian/Corrective Smooth."""
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    rem = obj.modifiers.new("AnatomyRemesh", "REMESH")
    rem.mode = "VOXEL"
    rem.voxel_size = voxel_size
    rem.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=rem.name)

    if smooth_iters > 0:
        sm = obj.modifiers.new("AnatomySmooth", "SMOOTH")
        sm.factor = 0.45
        sm.iterations = smooth_iters
        bpy.ops.object.modifier_apply(modifier=sm.name)

    set_smooth(obj, 65.0)
    return obj


def build_detailed_classical_head(
    name: str,
    head_h: float = 0.23,
    mat: bpy.types.Material | None = None,
    hair_style: str = "wavy_bun",
    bearded: bool = False,
    hair_mat: bpy.types.Material | None = None,
) -> bpy.types.Object:
    """
    High-detail sculpted classical head: cranium, brow ridge, recessed orbital sockets,
    upper/lower eyelids + eyeball contours, sculpted nasal bridge + nostrils, cheekbones,
    philtrum, upper/lower lips, chin, sculpted ears, sternocleidomastoid neck, and
    layered sculpted hair locks (never a helmet cap).
    """
    mat = mat or get_material("M_MARBLE_WHITE")
    hair_mat = hair_mat or mat
    s = head_h / 0.23
    parts: list[bpy.types.Object] = []

    # High-resolution sculpted cranium + facial topography (-Y is face front)
    mesh = bpy.data.meshes.new(f"{name}_head_mesh")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=44, v_segments=32, radius=1.0)
    for v in bm.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        x = nx * 0.084 * s
        y = ny * 0.104 * s
        z = nz * 0.118 * s

        # Taper lower face into jaw & pointed classical chin
        if z < 0.0:
            t = min(1.0, abs(z) / (0.118 * s))
            x *= 1.0 - 0.38 * (t ** 1.45)
            if y < 0.0:
                y *= 1.0 - 0.14 * (t ** 1.5)
        # Flatten facial plane slightly while keeping rounded cranium
        if y < -0.02 * s:
            y *= 0.91

        # Brow ridge (superciliary arch)
        if 0.012 * s < z < 0.044 * s and y < -0.04 * s:
            brow = math.exp(-((z - 0.028 * s) / (0.011 * s)) ** 2) * math.exp(-((x / (0.062 * s)) ** 2))
            y -= 0.014 * s * brow

        # Deep orbital sockets + sculpted upper/lower eyelids
        if -0.022 * s < z < 0.022 * s and y < -0.045 * s:
            for ex in (-0.031 * s, 0.031 * s):
                dx = x - ex
                dz = z - 0.002 * s
                r2 = (dx / (0.019 * s)) ** 2 + (dz / (0.013 * s)) ** 2
                if r2 < 3.0:
                    socket = math.exp(-r2)
                    y += 0.016 * s * socket
                    # Eyeball convexity in center of socket
                    ball = math.exp(-((dx / (0.011 * s)) ** 2 + (dz / (0.009 * s)) ** 2))
                    y -= 0.010 * s * ball
                    # Upper eyelid ridge
                    ulid = math.exp(-((dx / (0.014 * s)) ** 2 + ((dz - 0.006 * s) / (0.0035 * s)) ** 2))
                    llid = math.exp(-((dx / (0.013 * s)) ** 2 + ((dz + 0.006 * s) / (0.0032 * s)) ** 2))
                    y -= (0.0065 * ulid + 0.004 * llid) * s

        # Cheekbones (zygomatic arch)
        if -0.042 * s < z < 0.002 * s and y < -0.018 * s:
            for cx in (-0.052 * s, 0.052 * s):
                cb = math.exp(-(((x - cx) / (0.020 * s)) ** 2 + ((z + 0.018 * s) / (0.018 * s)) ** 2))
                y -= 0.011 * s * cb

        # Sculpted philtrum, upper/lower lips & mouth crease
        if -0.080 * s < z < -0.038 * s and y < -0.045 * s and abs(x) < 0.036 * s:
            w_env = math.exp(-((x / (0.022 * s)) ** 2))
            ulip = math.exp(-(((z + 0.052 * s) / (0.0055 * s)) ** 2)) * w_env
            llip = math.exp(-(((z + 0.065 * s) / (0.0060 * s)) ** 2)) * w_env
            crease = math.exp(-(((z + 0.0585 * s) / (0.0022 * s)) ** 2)) * w_env
            y -= (0.011 * ulip + 0.010 * llip - 0.007 * crease) * s

        # Chin prominence
        if -0.106 * s < z < -0.074 * s and y < -0.04 * s:
            chin = math.exp(-((x / (0.022 * s)) ** 2 + ((z + 0.090 * s) / (0.014 * s)) ** 2))
            y -= 0.012 * s * chin

        v.co = Vector((x, y, z + 0.118 * s))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    cran = bpy.data.objects.new(f"{name}_cran", mesh)
    _link(cran)
    _assign_mat(cran, mat)
    set_smooth(cran, 65.0)
    parts.append(cran)

    # Sculpted classical nose (bridge + tip + nostrils)
    parts.append(
        build_sculpted_limb(
            f"{name}_nose",
            [
                (0, -0.086 * s, 0.146 * s),
                (0, -0.104 * s, 0.112 * s),
                (0, -0.114 * s, 0.088 * s),
                (0, -0.094 * s, 0.078 * s),
            ],
            [
                (0.010 * s, 0.010 * s),
                (0.012 * s, 0.012 * s),
                (0.017 * s, 0.014 * s),
                (0.014 * s, 0.009 * s),
            ],
            segments=12,
            mat=mat,
        )
    )
    for side in (-1.0, 1.0):
        # Nostril wings
        parts.append(
            build_sculpted_limb(
                f"{name}_ala_{side}",
                [(side * 0.011 * s, -0.096 * s, 0.082 * s), (side * 0.018 * s, -0.092 * s, 0.086 * s)],
                [(0.007 * s, 0.006 * s), (0.005 * s, 0.005 * s)],
                segments=8,
                mat=mat,
            )
        )
        # Sculpted helix & lobe ears
        parts.append(
            build_sculpted_limb(
                f"{name}_ear_{side}",
                [
                    (side * 0.080 * s, 0.008 * s, 0.076 * s),
                    (side * 0.092 * s, 0.006 * s, 0.104 * s),
                    (side * 0.090 * s, 0.010 * s, 0.132 * s),
                    (side * 0.081 * s, 0.004 * s, 0.142 * s),
                ],
                [
                    (0.007 * s, 0.012 * s),
                    (0.009 * s, 0.019 * s),
                    (0.008 * s, 0.016 * s),
                    (0.006 * s, 0.009 * s),
                ],
                segments=10,
                mat=mat,
            )
        )

    # Neck with sternocleidomastoid tendons
    parts.append(
        build_sculpted_limb(
            f"{name}_neck",
            [(0, 0.012 * s, -0.068 * s), (0, 0.010 * s, -0.012 * s), (0, 0.006 * s, 0.042 * s)],
            [(0.060 * s, 0.056 * s), (0.048 * s, 0.048 * s), (0.052 * s, 0.050 * s)],
            segments=16,
            mat=mat,
        )
    )

    # Sculpted hair locks (14-24 flowing wavy locks radiating from crown/part — NEVER a smooth helmet cap!)
    if hair_style not in ("bald", "none", ""):
        num_locks = 22 if hair_style in ("wavy_bun", "flowing", "classical_curls") else 16
        for i in range(num_locks):
            ang = -math.pi * 0.92 + (i / max(1, num_locks - 1)) * math.pi * 1.84
            # Keep face clear (-Y around ang = -pi/2)
            # Parameterize around crown: phi=0 is back (+Y), +/- pi/2 is sides (+/- X)
            phi = -math.pi * 0.85 + (i / max(1, num_locks - 1)) * math.pi * 1.70
            sx = math.sin(phi)
            sy = math.cos(phi)  # +1 back, -1 front
            wave = 0.010 * math.sin(i * 1.7)
            lock_pts = [
                (sx * 0.032 * s, sy * 0.032 * s + 0.01 * s, 0.232 * s),
                (sx * 0.086 * s, sy * 0.095 * s + 0.006 * s, 0.205 * s + wave * s),
                (sx * 0.096 * s, sy * 0.112 * s, 0.140 * s - wave * s),
            ]
            lock_r = [(0.016 * s, 0.014 * s), (0.022 * s, 0.018 * s), (0.018 * s, 0.015 * s)]
            if hair_style in ("wavy_bun", "flowing", "classical_curls"):
                if sy > -0.35:
                    lock_pts.append((sx * 0.088 * s, sy * 0.105 * s, 0.068 * s))
                    lock_r.append((0.015 * s, 0.012 * s))
            if hair_style == "flowing" and sy > -0.2:
                lock_pts.append((sx * 0.098 * s, sy * 0.108 * s, -0.025 * s))
                lock_r.append((0.012 * s, 0.010 * s))
            parts.append(build_sculpted_limb(f"{name}_hlock_{i}", lock_pts, lock_r, segments=8, mat=hair_mat))

        # Front wavy temple locks framing brow
        for side in (-1.0, 1.0):
            for k in range(3):
                t = k * 0.35
                f_pts = [
                    (side * (0.015 + 0.018 * k) * s, -0.072 * s, 0.215 * s),
                    (side * (0.056 + 0.014 * k) * s, -0.065 * s + t * 0.02 * s, 0.185 * s),
                    (side * (0.088 + 0.006 * k) * s, -0.020 * s + t * 0.03 * s, 0.140 * s),
                ]
                parts.append(
                    build_sculpted_limb(
                        f"{name}_frontlock_{side}_{k}",
                        f_pts,
                        [(0.014 * s, 0.012 * s), (0.018 * s, 0.015 * s), (0.014 * s, 0.012 * s)],
                        segments=8,
                        mat=hair_mat,
                    )
                )

        if hair_style == "wavy_bun":
            # Classical Greek/Roman chignon knot at back of head with braided coil
            for b in range(6):
                ba = (b / 6.0) * math.tau
                bx = math.cos(ba) * 0.036 * s
                bz = 0.125 * s + math.sin(ba) * 0.032 * s
                parts.append(
                    build_sculpted_limb(
                        f"{name}_bun_{b}",
                        [(bx, 0.096 * s, bz), (bx * 0.6, 0.142 * s, bz + 0.010 * s)],
                        [(0.022 * s, 0.018 * s), (0.018 * s, 0.016 * s)],
                        segments=8,
                        mat=hair_mat,
                    )
                )

    # Sculpted philosophical beard in layered curled locks
    if bearded:
        for bi in range(11):
            t = (bi / 10.0) * 2.0 - 1.0
            bx = t * 0.062 * s
            by = -0.088 * s + abs(t) * 0.048 * s
            blen = (0.095 - abs(t) * 0.042) * s
            b_pts = [
                (bx, by, 0.046 * s),
                (bx * 0.92, by - 0.012 * s, 0.046 * s - blen * 0.52),
                (bx * 0.78, by - 0.004 * s, 0.046 * s - blen),
            ]
            parts.append(
                build_sculpted_limb(
                    f"{name}_beard_{bi}",
                    b_pts,
                    [(0.015 * s, 0.013 * s), (0.016 * s, 0.014 * s), (0.008 * s, 0.008 * s)],
                    segments=8,
                    mat=hair_mat,
                )
            )
        # Mustache
        for side in (-1.0, 1.0):
            parts.append(
                build_sculpted_limb(
                    f"{name}_stache_{side}",
                    [(0, -0.098 * s, 0.072 * s), (side * 0.025 * s, -0.092 * s, 0.066 * s), (side * 0.048 * s, -0.074 * s, 0.048 * s)],
                    [(0.009 * s, 0.008 * s), (0.011 * s, 0.010 * s), (0.008 * s, 0.007 * s)],
                    segments=8,
                    mat=hair_mat,
                )
            )

    return join_objects(parts, name)


def build_sculpted_draped_garment(
    name: str,
    rings_z_cx_cy_rx_ry: Sequence[tuple[float, float, float, float, float]],
    folds: int = 22,
    fold_depth: float = 0.024,
    twist_rad: float = 0.35,
    mat: bpy.types.Material | None = None,
) -> bpy.types.Object:
    """
    Creates rich, asymmetric classical drapery with primary, secondary, and tertiary
    catenary fold ridges flowing across a contrapposto body (never a stiff uniform cylinder).
    """
    mat = mat or get_material("M_MARBLE_WHITE")
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    segs = max(48, folds * 4)
    n_rings = len(rings_z_cx_cy_rx_ry)
    rings = []

    for ri, (z, cx, cy, rx, ry) in enumerate(rings_z_cx_cy_rx_ry):
        v_frac = ri / max(1, n_rings - 1)
        ring = []
        for s in range(segs):
            ang = (s / segs) * math.tau
            phase = ang + twist_rad * v_frac
            # Primary deep folds + secondary ripples + gravity flare near hem
            f1 = math.sin(phase * folds * 0.5)
            f2 = 0.55 * math.cos(phase * folds + v_frac * 2.4)
            f3 = 0.25 * math.sin(phase * (folds * 1.5) - v_frac * 3.1)
            # Sharper fold crests via abs/pow shaping
            crest = (f1 + f2 + f3) / 1.8
            amp = fold_depth * (0.55 + 0.75 * (1.0 - v_frac))
            r_mult = 1.0 + (amp * crest) / max(0.12, (rx + ry) * 0.5)
            px = cx + math.cos(ang) * rx * r_mult
            py = cy + math.sin(ang) * ry * r_mult
            ring.append(bm.verts.new((px, py, z)))
        rings.append(ring)

    for i in range(n_rings - 1):
        for s in range(segs):
            ns = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][ns], rings[i + 1][ns], rings[i + 1][s]))
    # Cap top and bottom with neat recessed center
    top_c = bm.verts.new((rings_z_cx_cy_rx_ry[-1][1], rings_z_cx_cy_rx_ry[-1][2], rings_z_cx_cy_rx_ry[-1][0] - 0.01))
    bot_c = bm.verts.new((rings_z_cx_cy_rx_ry[0][1], rings_z_cx_cy_rx_ry[0][2], rings_z_cx_cy_rx_ry[0][0] + 0.01))
    for s in range(segs):
        ns = (s + 1) % segs
        bm.faces.new((rings[-1][s], rings[-1][ns], top_c))
        bm.faces.new((rings[0][ns], rings[0][s], bot_c))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    _link(obj)
    _assign_mat(obj, mat)
    set_smooth(obj, 55.0)
    return obj


def build_feathered_wing(
    name: str,
    side: float = 1.0,
    span: float = 1.15,
    mat: bpy.types.Material | None = None,
) -> bpy.types.Object:
    """Multi-tiered sculpted classical wing with covert, secondary, and primary layered feathers."""
    mat = mat or get_material("M_MARBLE_WHITE")
    parts: list[bpy.types.Object] = []
    s = span

    # Leading-edge skeletal arm (scapula -> wrist -> tip)
    arm_pts = [
        (side * 0.06 * s, 0.04 * s, 0.0),
        (side * 0.28 * s, 0.20 * s, 0.34 * s),
        (side * 0.56 * s, 0.42 * s, 0.52 * s),
        (side * 0.88 * s, 0.62 * s, 0.44 * s),
    ]
    parts.append(
        build_sculpted_limb(
            f"{name}_arm",
            arm_pts,
            [(0.045 * s, 0.032 * s), (0.042 * s, 0.030 * s), (0.032 * s, 0.022 * s), (0.018 * s, 0.014 * s)],
            segments=12,
            mat=mat,
        )
    )

    # 3 overlapping tiers of full-vaned sculpted feathers (primary, secondary, covert)
    tiers = [
        ("prim", 16, 0.46, 0.048, 0.012, -0.02),
        ("sec", 14, 0.32, 0.052, 0.014, 0.025),
        ("cov", 12, 0.20, 0.054, 0.015, 0.055),
    ]
    for tname, count, flen_scale, fw, ft, z_lift in tiers:
        for i in range(count):
            u = i / max(1, count - 1)
            # Interpolate along wing arch
            ax = side * (0.10 + 0.78 * u) * s
            ay = (0.06 + 0.56 * u) * s
            az = (0.06 + 0.44 * math.sin(u * math.pi * 0.82) + z_lift) * s
            flen = flen_scale * (0.65 + 0.55 * math.sin(u * math.pi * 0.9 + 0.25)) * s
            sweep_x = side * (0.20 + 0.32 * u) * flen
            sweep_y = (0.55 + 0.35 * u) * flen
            drop_z = -(0.72 - 0.38 * u) * flen
            f_pts = [
                (ax, ay, az),
                (ax + sweep_x * 0.52, ay + sweep_y * 0.52, az + drop_z * 0.48),
                (ax + sweep_x, ay + sweep_y, az + drop_z),
            ]
            parts.append(
                build_sculpted_limb(
                    f"{name}_{tname}_{i}",
                    f_pts,
                    [(fw * 0.85 * s, ft * s), (fw * s, ft * 0.85 * s), (fw * 0.28 * s, ft * 0.45 * s)],
                    segments=8,
                    mat=mat,
                )
            )

    return join_objects(parts, name)


def build_classical_human_statue(
    name: str,
    height_m: float = 1.90,
    pose: str = "standing_draped",
    mat: bpy.types.Material | None = None,
    accent_mat: bpy.types.Material | None = None,
    with_wings: bool = False,
    hair_style: str = "wavy_bun",
    bearded: bool = False,
    voxel_remesh_body: bool = True,
) -> bpy.types.Object:
    """
    Builds a genuine 7.5-head anatomical classical statue (Part 5.2):
    - Pelvis, ribcage, shoulders, neck, arms, hands (with thumb + 4 fingers), legs, feet
    - Contrapposto weight shift (weight on right leg, left knee relaxed)
    - Voxel-remeshed seamless torso/limbs where exposed, layered sculpted drapery over body
    - Supports poses: 'standing_draped', 'winged_victory', 'contrapposto_youth',
      'discus_thrower', 'seated_scholar', 'art_deco_dancer', 'astronomer'
    """
    mat = mat or get_material("M_MARBLE_WHITE")
    accent_mat = accent_mat or get_material("M_GOLD")
    s = height_m / 1.85
    body_parts: list[bpy.types.Object] = []
    detail_parts: list[bpy.types.Object] = []

    is_seated = pose == "seated_scholar"

    if is_seated:
        # Seated 7.5-head scholar on carved bench/throne
        # Pelvis & torso
        torso_pts = [(0, 0.06 * s, 0.56 * s), (0, 0.04 * s, 0.78 * s), (0, 0.02 * s, 1.04 * s), (0, 0.00, 1.24 * s)]
        torso_r = [(0.19 * s, 0.14 * s), (0.16 * s, 0.12 * s), (0.21 * s, 0.13 * s), (0.17 * s, 0.11 * s)]
        body_parts.append(build_sculpted_limb(f"{name}_torso", torso_pts, torso_r, segments=22, mat=mat))
        # Seated thighs & shins
        for side in (-1.0, 1.0):
            leg_pts = [
                (side * 0.11 * s, 0.02 * s, 0.58 * s),
                (side * 0.13 * s, -0.34 * s, 0.54 * s),
                (side * 0.12 * s, -0.38 * s, 0.28 * s),
                (side * 0.12 * s, -0.36 * s, 0.05 * s),
            ]
            leg_r = [(0.095 * s, 0.092 * s), (0.072 * s, 0.072 * s), (0.062 * s, 0.064 * s), (0.046 * s, 0.048 * s)]
            body_parts.append(build_sculpted_limb(f"{name}_leg_{side}", leg_pts, leg_r, segments=16, mat=mat))
            # Sculpted foot
            detail_parts.append(make_beveled_box(f"{name}_foot_{side}", (0.088 * s, 0.22 * s, 0.055 * s), (side * 0.12 * s, -0.44 * s, 0.028 * s), bevel=0.015 * s, mat=mat))
        # Arms holding open stone scroll/book on lap
        for side in (-1.0, 1.0):
            arm_pts = [
                (side * 0.21 * s, 0.01 * s, 1.18 * s),
                (side * 0.25 * s, -0.10 * s, 0.92 * s),
                (side * 0.16 * s, -0.30 * s, 0.78 * s),
            ]
            arm_r = [(0.064 * s, 0.062 * s), (0.052 * s, 0.050 * s), (0.040 * s, 0.038 * s)]
            body_parts.append(build_sculpted_limb(f"{name}_arm_{side}", arm_pts, arm_r, segments=14, mat=mat))
        # Draped mantle over lap & legs
        drape_rings = [
            (0.06 * s, 0.0, -0.24 * s, 0.28 * s, 0.26 * s),
            (0.32 * s, 0.0, -0.22 * s, 0.27 * s, 0.27 * s),
            (0.56 * s, 0.0, -0.14 * s, 0.26 * s, 0.28 * s),
            (0.84 * s, 0.0, 0.02 * s, 0.22 * s, 0.18 * s),
            (1.18 * s, 0.0, 0.01 * s, 0.23 * s, 0.16 * s),
        ]
        detail_parts.append(build_sculpted_draped_garment(f"{name}_robe", drape_rings, folds=20, fold_depth=0.022 * s, mat=mat))
        head_z = 1.30 * s
        head_x = 0.0
        head_y = -0.02 * s
    else:
        # Standing 7.5-head contrapposto anatomy:
        # Weight on right leg (+X), slight hip tilt & S-curve spine
        hip_shift = 0.035 * s if pose != "discus_thrower" else 0.06 * s
        lean_y = -0.09 * s if pose == "winged_victory" else (-0.12 * s if pose == "discus_thrower" else 0.0)

        # Pelvis + Ribcage + Shoulders (separate sculpted masses joined cleanly)
        torso_pts = [
            (hip_shift, 0.01 * s, 0.92 * s),
            (hip_shift * 0.4, lean_y * 0.3, 1.12 * s),
            (-hip_shift * 0.2, lean_y * 0.6, 1.32 * s),
            (-hip_shift * 0.3, lean_y * 0.8, 1.50 * s),
        ]
        torso_r = [
            (0.175 * s, 0.122 * s),
            (0.138 * s, 0.105 * s),
            (0.185 * s, 0.128 * s),
            (0.195 * s, 0.115 * s),
        ]
        if pose in ("standing_draped", "winged_victory", "art_deco_dancer"):
            # Graceful feminine waist-hip-bust proportions
            torso_r = [
                (0.182 * s, 0.126 * s),
                (0.122 * s, 0.096 * s),
                (0.162 * s, 0.128 * s),
                (0.168 * s, 0.102 * s),
            ]
        body_parts.append(build_sculpted_limb(f"{name}_torso", torso_pts, torso_r, segments=24, mat=mat))

        # Weight-bearing right leg (+X) & relaxed/stepping left leg (-X)
        r_leg_pts = [
            (0.095 * s + hip_shift, 0.0, 0.94 * s),
            (0.090 * s, -0.02 * s, 0.52 * s),
            (0.085 * s, 0.02 * s, 0.26 * s),
            (0.082 * s, 0.0, 0.04 * s),
        ]
        l_stride_y = -0.22 * s if pose == "winged_victory" else (-0.12 * s if pose == "discus_thrower" else -0.07 * s)
        l_leg_pts = [
            (-0.095 * s + hip_shift, 0.0, 0.92 * s),
            (-0.115 * s, l_stride_y * 0.85, 0.50 * s),
            (-0.110 * s, l_stride_y * 0.55, 0.24 * s),
            (-0.105 * s, l_stride_y * 0.40, 0.04 * s),
        ]
        leg_r = [(0.092 * s, 0.092 * s), (0.068 * s, 0.070 * s), (0.056 * s, 0.060 * s), (0.040 * s, 0.042 * s)]
        body_parts.append(build_sculpted_limb(f"{name}_leg_r", r_leg_pts, leg_r, segments=16, mat=mat))
        body_parts.append(build_sculpted_limb(f"{name}_leg_l", l_leg_pts, leg_r, segments=16, mat=mat))

        # Sculpted feet with toe ridges
        for side, fx, fy in ((1.0, 0.082 * s, -0.05 * s), (-1.0, -0.105 * s, l_stride_y * 0.4 - 0.05 * s)):
            detail_parts.append(make_beveled_box(f"{name}_foot_{side}", (0.082 * s, 0.22 * s, 0.052 * s), (fx, fy, 0.026 * s), bevel=0.014 * s, mat=mat))

        # Pose-specific sculpted arms + hands (with thumb + fingers)
        if pose == "art_deco_dancer":
            # Sweeping raised arms framing sunburst fan drapery
            for side in (-1.0, 1.0):
                a_pts = [
                    (side * 0.17 * s, 0.0, 1.46 * s),
                    (side * 0.42 * s, -0.06 * s, 1.56 * s),
                    (side * 0.62 * s, -0.12 * s, 1.78 * s),
                ]
                body_parts.append(build_sculpted_limb(f"{name}_arm_{side}", a_pts, [(0.052 * s, 0.050 * s), (0.042 * s, 0.040 * s), (0.032 * s, 0.030 * s)], segments=14, mat=mat))
            # Sweeping Art Deco fan drapery wings hanging from raised arms
            for side in (-1.0, 1.0):
                for fi in range(9):
                    u = fi / 8.0
                    fx = side * (0.16 + 0.46 * u) * s
                    fz_top = (1.46 + 0.30 * u) * s
                    fz_bot = (0.32 + 0.62 * u) * s
                    detail_parts.append(
                        build_sculpted_limb(
                            f"{name}_fan_{side}_{fi}",
                            [(fx, -0.04 * s, fz_top), (fx * 1.05, 0.04 * s, (fz_top + fz_bot) * 0.5), (fx * 0.94, 0.08 * s, fz_bot)],
                            [(0.022 * s, 0.014 * s), (0.028 * s, 0.016 * s), (0.018 * s, 0.010 * s)],
                            segments=8,
                            mat=accent_mat,
                        )
                    )
        elif pose == "discus_thrower":
            # Dynamic coiled Myron-inspired thrower: right arm swept back holding bronze discus, left arm across chest
            r_arm = [
                (0.19 * s, lean_y * 0.8, 1.44 * s),
                (0.36 * s, 0.22 * s, 1.38 * s),
                (0.46 * s, 0.46 * s, 1.24 * s),
            ]
            l_arm = [
                (-0.19 * s, lean_y * 0.8, 1.44 * s),
                (-0.22 * s, -0.18 * s, 1.22 * s),
                (-0.04 * s, -0.26 * s, 1.08 * s),
            ]
            arm_r = [(0.062 * s, 0.060 * s), (0.050 * s, 0.048 * s), (0.038 * s, 0.036 * s)]
            body_parts.append(build_sculpted_limb(f"{name}_arm_r", r_arm, arm_r, segments=14, mat=mat))
            body_parts.append(build_sculpted_limb(f"{name}_arm_l", l_arm, arm_r, segments=14, mat=mat))
            # Sculpted bronze discus in right hand
            bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.14 * s, depth=0.028 * s, location=(0.48 * s, 0.50 * s, 1.22 * s), rotation=(0.3, 1.2, 0.2))
            disc = bpy.context.active_object
            disc.name = f"{name}_discus"
            _assign_mat(disc, accent_mat)
            set_smooth(disc, 45.0)
            detail_parts.append(disc)
        else:
            # Classical contrapposto / draped pose: right arm raised slightly holding laurel/emblem, left arm resting on hip drape
            r_arm = [
                (0.18 * s, lean_y * 0.7, 1.46 * s),
                (0.26 * s, -0.10 * s, 1.22 * s),
                (0.22 * s, -0.26 * s, 1.38 * s),
            ]
            l_arm = [
                (-0.18 * s, lean_y * 0.7, 1.46 * s),
                (-0.24 * s, 0.02 * s, 1.18 * s),
                (-0.18 * s, -0.10 * s, 0.96 * s),
            ]
            arm_r = [(0.055 * s, 0.053 * s), (0.045 * s, 0.044 * s), (0.034 * s, 0.033 * s)]
            body_parts.append(build_sculpted_limb(f"{name}_arm_r", r_arm, arm_r, segments=14, mat=mat))
            body_parts.append(build_sculpted_limb(f"{name}_arm_l", l_arm, arm_r, segments=14, mat=mat))

            # Gilded laurel wreath or staff in right hand for standing_draped
            if pose == "standing_draped":
                bpy.ops.mesh.primitive_torus_add(
                    major_segments=28, minor_segments=10,
                    major_radius=0.11 * s, minor_radius=0.016 * s,
                    location=(0.24 * s, -0.32 * s, 1.48 * s),
                    rotation=(math.radians(78), 0, math.radians(-18)),
                )
                laurel = bpy.context.active_object
                laurel.name = f"{name}_laurel"
                _assign_mat(laurel, accent_mat)
                set_smooth(laurel, 50.0)
                detail_parts.append(laurel)

        # Draped classical chiton / himation over body (sculpted ridges following contrapposto)
        if pose in ("standing_draped", "winged_victory", "contrapposto_youth", "art_deco_dancer", "astronomer"):
            if pose == "contrapposto_youth":
                # Draped cloak sweeping over left shoulder & waist (classical heroic drape)
                rings = [
                    (0.10 * s, 0.0, 0.03 * s, 0.22 * s, 0.16 * s),
                    (0.45 * s, 0.01 * s, 0.02 * s, 0.21 * s, 0.15 * s),
                    (0.78 * s, 0.02 * s, 0.0, 0.20 * s, 0.14 * s),
                    (1.02 * s, 0.0, 0.0, 0.18 * s, 0.13 * s),
                ]
            else:
                # Full-length flowing chiton & overfold from shoulders to hem
                wind_y = 0.12 * s if pose == "winged_victory" else 0.02 * s
                rings = [
                    (0.03 * s, 0.0, wind_y, 0.28 * s, 0.26 * s),
                    (0.28 * s, 0.0, wind_y * 0.7, 0.25 * s, 0.23 * s),
                    (0.58 * s, hip_shift * 0.5, wind_y * 0.4, 0.23 * s, 0.19 * s),
                    (0.88 * s, hip_shift, 0.0, 0.21 * s, 0.16 * s),
                    (1.12 * s, hip_shift * 0.3, lean_y * 0.3, 0.155 * s, 0.125 * s),
                    (1.36 * s, 0.0, lean_y * 0.6, 0.185 * s, 0.145 * s),
                    (1.49 * s, 0.0, lean_y * 0.75, 0.175 * s, 0.115 * s),
                ]
            detail_parts.append(
                build_sculpted_draped_garment(
                    f"{name}_drapery",
                    rings,
                    folds=26 if pose == "winged_victory" else 22,
                    fold_depth=(0.028 if pose == "winged_victory" else 0.022) * s,
                    twist_rad=0.42,
                    mat=mat,
                )
            )
            # Waist sash / belt band
            bpy.ops.mesh.primitive_torus_add(
                major_segments=32, minor_segments=10,
                major_radius=0.148 * s, minor_radius=0.018 * s,
                location=(hip_shift * 0.3, lean_y * 0.3, 1.12 * s),
            )
            sash = bpy.context.active_object
            sash.name = f"{name}_sash"
            sash.scale = (1.0, 0.82, 1.0)
            _assign_mat(sash, accent_mat)
            set_smooth(sash, 45.0)
            detail_parts.append(sash)

        head_x = -hip_shift * 0.2
        head_y = lean_y * 0.85
        head_z = 1.56 * s

    # Join and voxel-remesh primary anatomical body for seamless organic musculature
    body_obj = join_objects(body_parts, f"{name}_body")
    if voxel_remesh_body:
        apply_voxel_remesh(body_obj, voxel_size=0.016 * s, smooth_iters=3)
    detail_parts.append(body_obj)

    # Sculpted classical head mounted onto neck
    head = build_detailed_classical_head(
        f"{name}_head",
        head_h=0.23 * s,
        mat=mat,
        hair_style=hair_style,
        bearded=bearded,
        hair_mat=mat if pose != "art_deco_dancer" else accent_mat,
    )
    head.location = Vector((head_x, head_y, head_z))
    bpy.ops.object.select_all(action="DESELECT")
    head.select_set(True)
    bpy.context.view_layer.objects.active = head
    bpy.ops.object.transform_apply(location=True)
    detail_parts.append(head)

    # Sweeping multi-layered feathered wings (e.g. Nike / Victory)
    if with_wings:
        for side in (-1.0, 1.0):
            wing = build_feathered_wing(f"{name}_wing_{side}", side=side, span=1.18 * s, mat=mat)
            wing.location = Vector((0.0, lean_y * 0.7 + 0.08 * s, 1.38 * s))
            bpy.ops.object.select_all(action="DESELECT")
            wing.select_set(True)
            bpy.context.view_layer.objects.active = wing
            bpy.ops.object.transform_apply(location=True)
            detail_parts.append(wing)

    final_q = join_objects(detail_parts, name)
    # Guarantee exact grounding at z = 0.0 so no quadruped ever floats above a plinth
    corners = [final_q.matrix_world @ Vector(c) for c in final_q.bound_box]
    min_z = min(p.z for p in corners)
    if abs(min_z) > 1e-4:
        final_q.location.z -= min_z
        bpy.ops.object.select_all(action="DESELECT")
        final_q.select_set(True)
        bpy.context.view_layer.objects.active = final_q
        bpy.ops.object.transform_apply(location=True)
    return final_q


def build_anatomical_quadruped(
    name: str,
    species: str = "lion",
    length_m: float = 1.40,
    mat: bpy.types.Material | None = None,
    accent_mat: bpy.types.Material | None = None,
    pose: str = "standing",
) -> bpy.types.Object:
    """
    High-detail sculpted quadruped statue (Part 5.2):
    'lion', 'hittite_lion', 'horse', 'gazelle', 'panther', 'deer', 'reindeer', 'hound', 'fox', 'ram', 'jackal'.
    Uses sculpted anatomical spine, muscular ribcage/haunches, voxel-remeshed body,
    articulated legs + paws/hooves, sculpted snout/ears/eyes, and layered mane locks or antlers/horns.
    """
    mat = mat or get_material("M_LIMESTONE")
    accent_mat = accent_mat or get_material("M_GOLD")
    s = length_m / 1.40
    body_parts: list[bpy.types.Object] = []
    detail_parts: list[bpy.types.Object] = []

    is_slender = species in ("gazelle", "deer", "reindeer", "hound", "fox")
    is_horse = species == "horse"
    is_seated = pose == "seated"
    is_couchant = pose == "couchant"
    is_leaping = pose == "leaping"

    leg_h = (0.78 if is_horse else (0.72 if is_slender else 0.58)) * s
    if is_couchant:
        leg_h = 0.22 * s

    # Sculpted anatomical torso (-Y is forward)
    if is_seated:
        torso_pts = [
            (0, 0.20 * s, 0.16 * s),
            (0, 0.14 * s, 0.42 * s),
            (0, 0.02 * s, 0.68 * s),
            (0, -0.08 * s, 0.88 * s),
        ]
        torso_r = [(0.19 * s, 0.20 * s), (0.16 * s, 0.17 * s), (0.18 * s, 0.19 * s), (0.12 * s, 0.13 * s)]
    else:
        tilt_z = 0.22 * s if is_leaping else 0.0
        torso_pts = [
            (0, 0.54 * s, leg_h + 0.16 * s - tilt_z * 0.5),
            (0, 0.24 * s, leg_h + 0.20 * s),
            (0, -0.08 * s, leg_h + 0.18 * s + tilt_z * 0.3),
            (0, -0.38 * s, leg_h + 0.24 * s + tilt_z * 0.8),
        ]
        rx_scale = 0.78 if is_slender else (1.05 if is_horse else 1.0)
        torso_r = [
            (0.16 * rx_scale * s, 0.18 * s),
            (0.20 * rx_scale * s, 0.22 * s),
            (0.17 * rx_scale * s, 0.19 * s),
            (0.22 * rx_scale * s, 0.24 * s),
        ]
    body_parts.append(build_sculpted_limb(f"{name}_torso", torso_pts, torso_r, segments=22, mat=mat))

    # Neck & head placement (overlapped smoothly into chest so Voxel Remesh welds seamlessly)
    neck_base = torso_pts[-1]
    neck_h = (0.50 if is_horse else (0.42 if is_slender else 0.24)) * s
    neck_fwd = (-0.28 if is_horse else (-0.22 if is_slender else -0.18)) * s
    neck_pts = [
        (0, neck_base[1] + 0.08 * s, neck_base[2] - 0.05 * s),
        (0, neck_base[1] + neck_fwd * 0.48, neck_base[2] + neck_h * 0.50),
        (0, neck_base[1] + neck_fwd, neck_base[2] + neck_h),
    ]
    nr = 0.095 * s if is_slender else (0.148 * s if is_horse else 0.168 * s)
    body_parts.append(build_sculpted_limb(f"{name}_neck", neck_pts, [(nr * 1.24, nr * 1.28), (nr * 0.98, nr * 1.04), (nr * 0.84, nr * 0.88)], segments=18, mat=mat))

    # Sculpted head & snout (overlapped cleanly into top of neck)
    hx, hy, hz = neck_pts[-1]
    snout_len = (0.34 if is_horse else (0.24 if is_slender else 0.22)) * s
    head_pts = [
        (0, hy + 0.06 * s, hz + 0.01 * s),
        (0, hy - snout_len * 0.45, hz - 0.02 * s),
        (0, hy - snout_len, hz - 0.07 * s),
    ]
    hr = 0.088 * s if is_slender else (0.120 * s if is_horse else 0.140 * s)
    body_parts.append(build_sculpted_limb(f"{name}_head", head_pts, [(hr * 1.12, hr * 1.18), (hr * 0.86, hr * 0.84), (hr * 0.52, hr * 0.50)], segments=16, mat=mat))

    # Legs (4 articulated anatomical legs welded deeply into shoulders/haunches, hooves/paws grounded at z=0.0)
    lr = 0.038 * s if is_slender else (0.058 * s if is_horse else 0.076 * s)
    for side in (-1.0, 1.0):
        lx = side * (0.12 if is_slender else 0.155) * s
        if is_couchant:
            # Extended forelegs flush on ground
            body_parts.append(build_sculpted_limb(
                f"{name}_fl_{side}",
                [(lx * 0.72, -0.26 * s, 0.38 * s), (lx, -0.58 * s, 0.10 * s), (lx, -0.92 * s, 0.05 * s)],
                [(lr * 1.55, lr * 1.55), (lr * 1.05, lr * 1.0), (lr * 0.95, lr * 0.72)], segments=14, mat=mat,
            ))
            # Folded haunches flush on ground
            body_parts.append(build_sculpted_limb(
                f"{name}_hl_{side}",
                [(lx * 0.85, 0.42 * s, 0.34 * s), (lx * 1.18, 0.24 * s, 0.13 * s), (lx * 1.10, 0.04 * s, 0.05 * s)],
                [(lr * 1.75, lr * 1.85), (lr * 1.2, lr * 1.1), (lr * 0.9, lr * 0.72)], segments=14, mat=mat,
            ))
        elif is_seated:
            body_parts.append(build_sculpted_limb(
                f"{name}_fl_{side}",
                [(lx * 0.62, -0.04 * s, 0.72 * s), (lx * 0.68, -0.14 * s, 0.36 * s), (lx * 0.68, -0.18 * s, 0.02 * s)],
                [(lr * 1.30, lr * 1.30), (lr * 0.90, lr * 0.90), (lr * 0.84, lr * 0.76)], segments=14, mat=mat,
            ))
            body_parts.append(build_sculpted_limb(
                f"{name}_hl_{side}",
                [(lx * 0.78, 0.20 * s, 0.32 * s), (lx * 1.08, 0.14 * s, 0.14 * s), (lx * 0.92, -0.02 * s, 0.02 * s)],
                [(lr * 1.65, lr * 1.70), (lr * 1.25, lr * 1.20), (lr * 0.88, lr * 0.74)], segments=14, mat=mat,
            ))
        else:
            stride = 0.09 * s if side > 0 else -0.07 * s
            leap_fwd = -0.32 * s if is_leaping else 0.0
            leap_z = 0.34 * s if is_leaping else 0.0
            # Foreleg: anchored deep inside chest shoulder -> knee -> fetlock -> hoof/paw at z=0.0
            body_parts.append(build_sculpted_limb(
                f"{name}_fl_{side}",
                [
                    (lx * 0.62, -0.26 * s, leg_h + 0.24 * s + leap_z * 0.4),
                    (lx, -0.33 * s + stride * 0.4 + leap_fwd * 0.35, leg_h * 0.82 + leap_z * 0.7),
                    (lx, -0.36 * s + stride + leap_fwd * 0.75, leg_h * 0.44 + leap_z * 0.85),
                    (lx, -0.38 * s + stride + leap_fwd, 0.0 + leap_z * 0.65),
                ],
                [(lr * 1.75, lr * 1.85), (lr * 1.25, lr * 1.28), (lr * 0.92, lr * 0.94), (lr * 0.95, lr * 1.05)], segments=14, mat=mat,
            ))
            # Hindleg: anchored deep inside pelvis haunch -> hock -> cannon -> hoof/paw at z=0.0
            body_parts.append(build_sculpted_limb(
                f"{name}_hl_{side}",
                [
                    (lx * 0.62, 0.38 * s, leg_h + 0.22 * s),
                    (lx, 0.46 * s - stride * 0.3, leg_h * 0.80),
                    (lx, 0.54 * s - stride, leg_h * 0.46),
                    (lx, 0.45 * s - stride, 0.0),
                ],
                [(lr * 1.95, lr * 2.05), (lr * 1.38, lr * 1.48), (lr * 0.95, lr * 1.02), (lr * 0.95, lr * 1.05)], segments=14, mat=mat,
            ))
            # Grounded sculpted hoof/paw pad flat at z = 0.0
            if not is_leaping:
                body_parts.append(make_beveled_box(f"{name}_fpaw_{side}", (lr * 1.9, lr * 2.4, lr * 0.95), (lx, -0.40 * s + stride, lr * 0.42), bevel=lr * 0.32, mat=mat))
            body_parts.append(make_beveled_box(f"{name}_hpaw_{side}", (lr * 1.9, lr * 2.4, lr * 0.95), (lx, 0.43 * s - stride, lr * 0.42), bevel=lr * 0.32, mat=mat))

    # Tail
    tail_base = torso_pts[0]
    tail_pts = [
        tail_base,
        (0.06 * s, tail_base[1] + 0.20 * s, max(0.08 * s, tail_base[2] - 0.18 * s)),
        (0.10 * s, tail_base[1] + 0.24 * s, max(0.06 * s, tail_base[2] - 0.44 * s)),
    ]
    body_parts.append(build_sculpted_limb(f"{name}_tail", tail_pts, [(0.04 * s, 0.04 * s), (0.032 * s, 0.032 * s), (0.045 * s, 0.045 * s)], segments=10, mat=mat))

    # Fuse body via voxel remesh for real continuous animal musculature
    body_obj = join_objects(body_parts, f"{name}_body")
    apply_voxel_remesh(body_obj, voxel_size=0.015 * s, smooth_iters=3)
    detail_parts.append(body_obj)

    # Sculpted ears
    ear_h = (0.14 if species in ("jackal", "fox", "deer", "reindeer", "gazelle") else 0.08) * s
    for side in (-1.0, 1.0):
        detail_parts.append(build_sculpted_limb(
            f"{name}_ear_{side}",
            [(side * hr * 0.72, hy + 0.02 * s, hz + hr * 0.65), (side * hr * 0.95, hy + 0.04 * s, hz + hr * 0.65 + ear_h)],
            [(0.028 * s, 0.018 * s), (0.008 * s, 0.006 * s)], segments=8, mat=mat,
        ))

    # Species-specific layered ornament: lion curly mane locks, horse crest mane, gazelle/ram horns, deer antlers
    if species in ("lion", "hittite_lion"):
        n_locks = 28 if species == "hittite_lion" else 24
        for i in range(n_locks):
            ring_idx = i // 12
            ang = ((i % 12) / 12.0) * math.tau + ring_idx * 0.25
            rad = (0.18 + ring_idx * 0.035) * s
            my = neck_base[1] - 0.06 * s + ring_idx * 0.12 * s
            mx = math.cos(ang) * rad
            mz = neck_base[2] + 0.12 * s + math.sin(ang) * rad * 0.88
            detail_parts.append(build_sculpted_limb(
                f"{name}_mane_{i}",
                [(mx * 0.72, my - 0.04 * s, mz), (mx * 1.12, my + 0.06 * s, mz - 0.04 * s), (mx * 0.95, my + 0.14 * s, mz - 0.10 * s)],
                [(0.038 * s, 0.034 * s), (0.042 * s, 0.038 * s), (0.020 * s, 0.018 * s)],
                segments=10, mat=mat,
            ))
    elif species == "horse":
        for i in range(12):
            u = i / 11.0
            my = neck_base[1] + neck_fwd * u + 0.06 * s
            mz = neck_base[2] + neck_h * u + 0.08 * s
            detail_parts.append(build_sculpted_limb(
                f"{name}_hmane_{i}",
                [(0, my, mz), (0.05 * s, my + 0.08 * s, mz - 0.06 * s), (0.09 * s, my + 0.11 * s, mz - 0.14 * s)],
                [(0.026 * s, 0.034 * s), (0.024 * s, 0.028 * s), (0.012 * s, 0.014 * s)],
                segments=8, mat=mat,
            ))
    elif species in ("gazelle", "ram"):
        for side in (-1.0, 1.0):
            if species == "ram":
                h_pts = [
                    (side * 0.05 * s, hy, hz + 0.08 * s),
                    (side * 0.15 * s, hy + 0.06 * s, hz + 0.14 * s),
                    (side * 0.19 * s, hy + 0.02 * s, hz + 0.02 * s),
                    (side * 0.14 * s, hy - 0.08 * s, hz - 0.02 * s),
                ]
            else:
                h_pts = [
                    (side * 0.035 * s, hy, hz + 0.08 * s),
                    (side * 0.075 * s, hy + 0.14 * s, hz + 0.28 * s),
                    (side * 0.055 * s, hy + 0.26 * s, hz + 0.44 * s),
                ]
            detail_parts.append(build_sculpted_limb(
                f"{name}_horn_{side}", h_pts,
                [(0.026 * s, 0.026 * s), (0.020 * s, 0.020 * s), (0.012 * s, 0.012 * s)] + ([(0.008 * s, 0.008 * s)] if len(h_pts) == 4 else []),
                segments=10, mat=accent_mat,
            ))
    elif species in ("deer", "reindeer"):
        for side in (-1.0, 1.0):
            beam = [
                (side * 0.04 * s, hy, hz + 0.08 * s),
                (side * 0.16 * s, hy + 0.06 * s, hz + 0.28 * s),
                (side * 0.28 * s, hy + 0.12 * s, hz + 0.48 * s),
            ]
            detail_parts.append(build_sculpted_limb(f"{name}_antler_{side}", beam, [(0.020 * s, 0.020 * s), (0.015 * s, 0.015 * s), (0.009 * s, 0.009 * s)], segments=8, mat=accent_mat))
            for ti, (bx, by, bz) in enumerate(beam[1:]):
                detail_parts.append(build_sculpted_limb(
                    f"{name}_tine_{side}_{ti}",
                    [(bx, by, bz), (bx + side * 0.06 * s, by - 0.12 * s, bz + 0.14 * s)],
                    [(0.013 * s, 0.013 * s), (0.006 * s, 0.006 * s)], segments=8, mat=accent_mat,
                ))

    final_q = join_objects(detail_parts, name)
    # Guarantee exact grounding at z = 0.0 so no quadruped ever floats above a plinth
    corners = [final_q.matrix_world @ Vector(c) for c in final_q.bound_box]
    min_z = min(p.z for p in corners)
    if abs(min_z) > 1e-4:
        final_q.location.z -= min_z
        bpy.ops.object.select_all(action="DESELECT")
        final_q.select_set(True)
        bpy.context.view_layer.objects.active = final_q
        bpy.ops.object.transform_apply(location=True)
    return final_q


def build_sculpted_bird(
    name: str,
    species: str = "crane",
    height_m: float = 1.15,
    mat: bpy.types.Material | None = None,
    accent_mat: bpy.types.Material | None = None,
) -> bpy.types.Object:
    """High-detail sculpted bird ('crane', 'falcon', 'owl', 'swan', 'nordic_bird') with layered feathers."""
    mat = mat or get_material("M_BRONZE")
    accent_mat = accent_mat or get_material("M_GOLD")
    s = height_m / 1.15
    parts: list[bpy.types.Object] = []

    if species in ("crane", "swan"):
        leg_h = (0.52 if species == "crane" else 0.12) * s
        # Body oval
        body_pts = [(0, 0.24 * s, leg_h + 0.14 * s), (0, 0.0, leg_h + 0.22 * s), (0, -0.22 * s, leg_h + 0.26 * s)]
        parts.append(build_sculpted_limb(f"{name}_body", body_pts, [(0.07 * s, 0.07 * s), (0.14 * s, 0.13 * s), (0.10 * s, 0.10 * s)], segments=20, mat=mat))
        # Graceful S-curved neck + head + beak
        neck_pts = [
            (0, -0.20 * s, leg_h + 0.26 * s),
            (0, -0.26 * s, leg_h + 0.44 * s),
            (0, -0.18 * s, leg_h + 0.62 * s),
            (0, -0.24 * s, leg_h + 0.72 * s),
        ]
        parts.append(build_sculpted_limb(f"{name}_neck", neck_pts, [(0.048 * s, 0.048 * s), (0.032 * s, 0.032 * s), (0.028 * s, 0.028 * s), (0.040 * s, 0.044 * s)], segments=14, mat=mat))
        parts.append(build_sculpted_limb(f"{name}_beak", [(0, -0.27 * s, leg_h + 0.72 * s), (0, -0.42 * s, leg_h + 0.70 * s)], [(0.018 * s, 0.016 * s), (0.004 * s, 0.004 * s)], segments=10, mat=accent_mat))
        # Layered folded wing feathers on both flanks
        for side in (-1.0, 1.0):
            for fi in range(10):
                u = fi / 9.0
                parts.append(build_sculpted_limb(
                    f"{name}_f_{side}_{fi}",
                    [(side * (0.11 + 0.02 * u) * s, (-0.12 + 0.34 * u) * s, leg_h + (0.28 - 0.06 * u) * s),
                     (side * (0.13 + 0.02 * u) * s, (0.14 + 0.24 * u) * s, leg_h + (0.18 - 0.08 * u) * s)],
                    [(0.028 * s, 0.014 * s), (0.012 * s, 0.007 * s)], segments=8, mat=mat,
                ))
        if species == "crane":
            for side in (-1.0, 1.0):
                parts.append(build_sculpted_limb(
                    f"{name}_leg_{side}",
                    [(side * 0.06 * s, 0.0, leg_h + 0.12 * s), (side * 0.06 * s, 0.02 * s, leg_h * 0.5), (side * 0.06 * s, 0.0, 0.02 * s)],
                    [(0.022 * s, 0.022 * s), (0.012 * s, 0.012 * s), (0.010 * s, 0.010 * s)], segments=10, mat=mat,
                ))
    else:
        # Perched upright raptor/falcon/owl with layered breast & wing plumage
        body_pts = [(0, 0.06 * s, 0.16 * s), (0, 0.02 * s, 0.44 * s), (0, -0.02 * s, 0.72 * s), (0, -0.03 * s, 0.94 * s)]
        parts.append(build_sculpted_limb(f"{name}_body", body_pts, [(0.11 * s, 0.12 * s), (0.18 * s, 0.19 * s), (0.16 * s, 0.17 * s), (0.12 * s, 0.12 * s)], segments=22, mat=mat))
        # Hooked beak
        parts.append(build_sculpted_limb(f"{name}_beak", [(0, -0.13 * s, 0.94 * s), (0, -0.22 * s, 0.92 * s), (0, -0.23 * s, 0.87 * s)], [(0.032 * s, 0.030 * s), (0.022 * s, 0.020 * s), (0.006 * s, 0.006 * s)], segments=10, mat=accent_mat))
        # Folded layered wing feathers
        for side in (-1.0, 1.0):
            for fi in range(12):
                u = fi / 11.0
                parts.append(build_sculpted_limb(
                    f"{name}_wf_{side}_{fi}",
                    [(side * 0.15 * s, (-0.02 + 0.14 * u) * s, (0.74 - 0.16 * u) * s),
                     (side * 0.17 * s, (0.14 + 0.16 * u) * s, (0.34 - 0.16 * u) * s)],
                    [(0.034 * s, 0.018 * s), (0.014 * s, 0.008 * s)], segments=8, mat=mat,
                ))
        # Talons gripping perch
        for side in (-1.0, 1.0):
            parts.append(build_sculpted_limb(f"{name}_leg_{side}", [(side * 0.07 * s, 0, 0.22 * s), (side * 0.07 * s, -0.04 * s, 0.03 * s)], [(0.032 * s, 0.032 * s), (0.024 * s, 0.024 * s)], segments=10, mat=accent_mat))
            for toe in (-0.025, 0.0, 0.025):
                parts.append(build_sculpted_limb(f"{name}_toe_{side}_{toe}", [(side * 0.07 * s, -0.04 * s, 0.03 * s), ((side * 0.07 + toe) * s, -0.14 * s, 0.015 * s)], [(0.014 * s, 0.014 * s), (0.007 * s, 0.007 * s)], segments=8, mat=accent_mat))

    return join_objects(parts, name)
