"""
Our Museum — Reproducible Blender 5.3 "Walk Together" Gallery Scene Builder
Builds a sunlit architectural gallery scene with the two stylized Our Museum
characters (male & female) standing side by side, both admiring the framed
floral still-life oil painting (Art_Left2_StillLife) on the left gallery wall.

Features:
- True single-mesh seamless capsules (zero cylinder/sphere shading creases)
- Exact 3D vector gaze calculation locking both visitors onto Art_Left2_StillLife
- Coherent late-afternoon directional window lighting (single shadow direction,
  no competing double shadows) + dedicated warm museum wash on the focal painting
- Matches the quiet-gallery design system (paper #F7F4EE, surface-2 #EFEAE2,
  ink #1D1B19, single oxblood #8E2F2F bench cushion, matte plaster & pale oak)
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Tuple

import bmesh
import bpy
from mathutils import Euler, Vector

from build_gallery import (
    build_gallery_scene,
    kelvin_to_rgb_linear,
    make_matte_material,
)


def _add_mesh_part(
    parent: bpy.types.Object,
    obj: bpy.types.Object,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = True
    obj.parent = parent
    return obj


def _make_seamless_capsule(
    parent: bpy.types.Object,
    name: str,
    radius: float,
    cyl_len: float,
    loc: Tuple[float, float, float],
    rot_deg: Tuple[float, float, float],
    mat: bpy.types.Material,
    taper_top: float = 1.0,
    taper_bot: float = 1.0,
    scale_xy: Tuple[float, float] = (1.0, 1.0),
) -> bpy.types.Object:
    """
    Build a TRUE single-mesh seamless capsule (continuous normals from top cap
    through shaft to bottom cap — zero shading seam at hemisphere joins).
    """
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    segs = 44
    cap_rings = 14
    shaft_rings = 6
    half_len = cyl_len * 0.5

    rings: list[list[bmesh.types.BMVert]] = []

    # Top pole
    top_pole = bm.verts.new((0.0, 0.0, half_len + radius * taper_top))

    # Top hemisphere rings (excluding pole, down to equator)
    for i in range(1, cap_rings + 1):
        phi = (math.pi * 0.5) * (i / cap_rings)  # 0 at pole -> pi/2 at equator
        r = radius * taper_top * math.sin(phi)
        z = half_len + radius * taper_top * math.cos(phi)
        ring = []
        for s in range(segs):
            th = (2.0 * math.pi * s) / segs
            ring.append(bm.verts.new((r * scale_xy[0] * math.cos(th), r * scale_xy[1] * math.sin(th), z)))
        rings.append(ring)

    # Shaft rings smoothly interpolating taper_top -> taper_bot
    for i in range(1, shaft_rings + 1):
        t = i / shaft_rings
        taper = taper_top * (1.0 - t) + taper_bot * t
        r = radius * taper
        z = half_len * (1.0 - 2.0 * t)
        ring = []
        for s in range(segs):
            th = (2.0 * math.pi * s) / segs
            ring.append(bm.verts.new((r * scale_xy[0] * math.cos(th), r * scale_xy[1] * math.sin(th), z)))
        rings.append(ring)

    # Bottom hemisphere rings (equator down to before bottom pole)
    for i in range(1, cap_rings):
        phi = (math.pi * 0.5) * (i / cap_rings)  # 0 at equator -> pi/2 at pole
        r = radius * taper_bot * math.cos(phi)
        z = -half_len - radius * taper_bot * math.sin(phi)
        ring = []
        for s in range(segs):
            th = (2.0 * math.pi * s) / segs
            ring.append(bm.verts.new((r * scale_xy[0] * math.cos(th), r * scale_xy[1] * math.sin(th), z)))
        rings.append(ring)

    bot_pole = bm.verts.new((0.0, 0.0, -half_len - radius * taper_bot))

    # Top cap fan
    first_ring = rings[0]
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new([top_pole, first_ring[s], first_ring[sn]])

    # Ring-to-ring quads
    for r_idx in range(len(rings) - 1):
        r0 = rings[r_idx]
        r1 = rings[r_idx + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new([r0[s], r1[s], r1[sn], r0[sn]])

    # Bottom cap fan
    last_ring = rings[-1]
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new([bot_pole, last_ring[sn], last_ring[s]])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj.location = loc
    obj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
    return _add_mesh_part(parent, obj, mat)


def _make_sphere(
    parent: bpy.types.Object,
    name: str,
    radius: float,
    loc: Tuple[float, float, float],
    mat: bpy.types.Material,
    scale: Tuple[float, float, float] = (1.0, 1.0, 1.0),
    rot_deg: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=26, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
    return _add_mesh_part(parent, obj, mat)


def _make_bevel_box(
    parent: bpy.types.Object,
    name: str,
    size: Tuple[float, float, float],
    loc: Tuple[float, float, float],
    mat: bpy.types.Material,
    bevel: float = 0.032,
    rot_deg: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    subsurf_levels: int = 0,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
    if bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 6
    if subsurf_levels > 0:
        sub = obj.modifiers.new("Subsurf", "SUBSURF")
        sub.levels = subsurf_levels
        sub.render_levels = subsurf_levels
    return _add_mesh_part(parent, obj, mat)


def _make_sculpted_ponytail(
    parent: bpy.types.Object,
    name: str,
    mat_hair: bpy.types.Material,
    mat_bow: bpy.types.Material,
) -> None:
    """
    Build a silky, continuous sculpted low ponytail sweeping gracefully down the
    back of the head (zero harsh multi-sphere pinch), with a refined matte cream tie.
    """
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    segs = 44
    # Profile slices from hair crown tie (t=0) down to tapered soft tip (t=1)
    # Each tuple: (y_offset, z_offset, rx, ry_depth)
    profile = [
        (0.115, 0.025, 0.070, 0.060),
        (0.155, -0.015, 0.112, 0.088),
        (0.178, -0.075, 0.132, 0.098),
        (0.184, -0.145, 0.126, 0.092),
        (0.175, -0.215, 0.104, 0.076),
        (0.158, -0.275, 0.072, 0.054),
        (0.142, -0.315, 0.036, 0.028),
    ]
    top_v = bm.verts.new((0.0, 0.095, 0.045))
    bot_v = bm.verts.new((0.0, 0.135, -0.335))

    rings: list[list[bmesh.types.BMVert]] = []
    for (yc, zc, rx, ry) in profile:
        ring = []
        for s in range(segs):
            th = (2.0 * math.pi * s) / segs
            ring.append(bm.verts.new((rx * math.cos(th), yc + ry * math.sin(th), zc)))
        rings.append(ring)

    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new([top_v, rings[0][s], rings[0][sn]])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new([r0[s], r1[s], r1[sn], r0[sn]])
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new([bot_v, rings[-1][sn], rings[-1][s]])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    _add_mesh_part(parent, obj, mat_hair)


def _make_dress_skirt(
    parent: bpy.types.Object,
    name: str,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    """Smooth softly curved A-line skirt with subtle rounded hem (zero sharp bottom edge)."""
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    segs = 64
    # (z, radius) from waist down to gently rounded hem and tucked inner underside
    profile = [
        (0.925, 0.140),
        (0.860, 0.162),
        (0.760, 0.200),
        (0.640, 0.242),
        (0.520, 0.278),
        (0.455, 0.292),
        (0.440, 0.288),
        (0.435, 0.274),
        (0.445, 0.235),
    ]
    rings = []
    for (z, r) in profile:
        ring = []
        for s in range(segs):
            th = (2.0 * math.pi * s) / segs
            ring.append(bm.verts.new((r * math.cos(th), r * 0.94 * math.sin(th), z)))
        rings.append(ring)

    top_c = bm.verts.new((0.0, 0.0, 0.930))
    bot_c = bm.verts.new((0.0, 0.0, 0.455))
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new([top_c, rings[0][s], rings[0][sn]])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new([r0[s], r1[s], r1[sn], r0[sn]])
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new([bot_c, rings[-1][sn], rings[-1][s]])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    return _add_mesh_part(parent, obj, mat)


def compute_yaw_pitch_to_target(
    head_pos: Vector,
    target: Vector,
) -> Tuple[float, float]:
    """
    Exact yaw & pitch (degrees) so character local -Y (face) points straight at target.
    - Local -Y rotated by Z(yaw) = (+sin(yaw), -cos(yaw), 0) => yaw = atan2(dx, -dy)
    - Local -Y rotated by X(pitch) = (0, -cos(pitch), -sin(pitch)) => pitch = -atan2(dz, horiz)
    """
    d = target - head_pos
    horiz = math.hypot(d.x, d.y)
    yaw_deg = math.degrees(math.atan2(d.x, -d.y))
    pitch_deg = -math.degrees(math.atan2(d.z, max(horiz, 1e-4)))
    return yaw_deg, pitch_deg


def add_gallery_character(
    name: str,
    character_base: str,
    location: Tuple[float, float, float],
    gaze_target: Vector,
    body_offset_deg: float = 0.0,
    forward_lean_deg: float = 0.0,
    stride: float = 0.0,
    left_arm_pitch_deg: float = 0.0,
    left_arm_roll_deg: float = 0.0,
    right_arm_pitch_deg: float = 0.0,
    right_arm_roll_deg: float = 0.0,
) -> bpy.types.Object:
    """
    Build a museum-grade sculpted Our Museum visitor grounded solidly at Z = 0.0,
    with seamless single-mesh capsules, zero joint gaps, and exact gaze alignment.
    """
    head_world = Vector((location[0], location[1], 1.495))
    exact_yaw, exact_pitch = compute_yaw_pitch_to_target(head_world, gaze_target)
    body_yaw = exact_yaw + body_offset_deg
    head_turn = -body_offset_deg  # Head turns smoothly to lock eyes squarely on gaze_target!

    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    root.location = location
    # Subtle forward_lean_deg tilts whole stance gently toward character front (-Y) via negative Rx
    root.rotation_euler = (math.radians(-forward_lean_deg), 0.0, math.radians(body_yaw))

    is_female = character_base == "female"

    # Harmonized quiet-gallery matte cloth, porcelain skin, and fine leather shoe finishes
    mat_skin = make_matte_material(f"{name}_Skin", "#F5D2B8", roughness=0.54, specular=0.22)
    mat_top = make_matte_material(
        f"{name}_Top",
        "#C86B7C" if is_female else "#52769E",
        roughness=0.78,
        specular=0.12,
        bump_scale=85.0,
        bump_strength=0.016,
    )
    mat_bottom = make_matte_material(
        f"{name}_Bottom",
        "#B5586B" if is_female else "#394C62",
        roughness=0.80,
        specular=0.10,
        bump_scale=85.0,
        bump_strength=0.016,
    )
    mat_hair = make_matte_material(
        f"{name}_Hair",
        "#472D28" if is_female else "#352A28",
        roughness=0.64,
        specular=0.24,
    )
    mat_shoe = make_matte_material(
        f"{name}_Shoe",
        "#F2EAE2" if is_female else "#2A313A",
        roughness=0.52,
        specular=0.24,
    )
    mat_sole = make_matte_material(f"{name}_Sole", "#D8CFC4" if is_female else "#1E2228", roughness=0.75, specular=0.10)
    mat_eye = make_matte_material(f"{name}_Eye", "#261D1F", roughness=0.22, specular=0.45)
    mat_bow = make_matte_material(f"{name}_Bow", "#F5EFEA", roughness=0.64, specular=0.14)
    mat_collar = make_matte_material(f"{name}_Collar", "#F7F4EE", roughness=0.72, specular=0.14)

    shoulder_x = 0.178 if is_female else 0.208
    hip_x = 0.082 if is_female else 0.096

    # ---- Seamless Torso / Dress / Tailored Jacket ----
    if is_female:
        # Smooth seamless tapered bodice (zero horizontal back ridge!)
        _make_seamless_capsule(
            root,
            f"{name}_Bodice",
            radius=0.146,
            cyl_len=0.25,
            loc=(0.0, 0.0, 1.075),
            rot_deg=(0.0, 0.0, 0.0),
            mat=mat_top,
            taper_top=1.03,
            taper_bot=0.95,
            scale_xy=(1.04, 0.86),
        )
        _make_dress_skirt(root, f"{name}_Skirt", mat_bottom)
        # Sculpted cream sash belt
        bpy.ops.mesh.primitive_torus_add(
            major_segments=60,
            minor_segments=22,
            major_radius=0.147,
            minor_radius=0.017,
            location=(0.0, 0.0, 0.92),
        )
        waist = _add_mesh_part(root, bpy.context.active_object, mat_bow)
        waist.name = f"{name}_Waistband"
        waist.scale = (1.03, 0.90, 1.0)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    else:
        # Single continuous tailored jacket torso (subdivided, smooth rounded shoulders & coat hem)
        _make_bevel_box(
            root,
            f"{name}_JacketBody",
            (0.365, 0.225, 0.56),
            (0.0, 0.0, 1.025),
            mat_top,
            bevel=0.075,
            subsurf_levels=2,
        )
        _make_bevel_box(
            root,
            f"{name}_Pelvis",
            (0.325, 0.205, 0.18),
            (0.0, 0.0, 0.725),
            mat_bottom,
            bevel=0.055,
            subsurf_levels=2,
        )
        # Tailored cream shirt collar hugging neck cleanly
        bpy.ops.mesh.primitive_torus_add(
            major_segments=52,
            minor_segments=20,
            major_radius=0.088,
            minor_radius=0.020,
            location=(0.0, 0.0, 1.308),
        )
        collar = _add_mesh_part(root, bpy.context.active_object, mat_collar)
        collar.name = f"{name}_Collar"

    # Seamless neck
    _make_seamless_capsule(
        root,
        f"{name}_Neck",
        radius=0.052,
        cyl_len=0.10,
        loc=(0.0, 0.0, 1.35),
        rot_deg=(0.0, 0.0, 0.0),
        mat=mat_skin,
    )

    # ---- Head Assembly (laser-locked onto gaze_target!) ----
    head_pivot = bpy.data.objects.new(f"{name}_HeadPivot", None)
    bpy.context.collection.objects.link(head_pivot)
    head_pivot.location = (0.0, 0.0, 1.495)
    head_pivot.rotation_euler = (math.radians(exact_pitch), 0.0, math.radians(head_turn))
    head_pivot.parent = root

    _make_sphere(head_pivot, f"{name}_Head", 0.192, (0.0, 0.0, 0.0), mat_skin)

    if is_female:
        _make_sphere(head_pivot, f"{name}_HairCap", 0.205, (0.0, 0.020, 0.042), mat_hair, scale=(1.01, 1.02, 0.91))
        _make_sculpted_ponytail(head_pivot, f"{name}_Ponytail", mat_hair, mat_bow)
    else:
        _make_sphere(head_pivot, f"{name}_HairCap", 0.204, (0.0, 0.022, 0.046), mat_hair, scale=(1.01, 1.03, 0.90))
        _make_sphere(head_pivot, f"{name}_HairCrown", 0.186, (0.0, 0.032, 0.072), mat_hair, scale=(0.98, 1.02, 0.76))

    _make_sphere(head_pivot, f"{name}_EyeL", 0.023, (-0.064, -0.174, 0.010), mat_eye)
    _make_sphere(head_pivot, f"{name}_EyeR", 0.023, (0.064, -0.174, 0.010), mat_eye)

    # ---- Seamless Single-Mesh Arms ----
    # Female: graceful gallery-visitor posture with both sleeves flowing cleanly beside her bodice
    # (gentle forward tuck without clipping into torso);
    # Male: cleanly outward beside his jacket (Ry(+deg) -> -X outward for Left arm;
    #       Ry(-deg) -> +X outward for Right arm) with zero shoulder/elbow seams.
    if is_female:
        arm_specs = (
            ("L", -shoulder_x, left_arm_pitch_deg, 5.5 + left_arm_roll_deg, 1.185, 0.048, 0.045),
            ("R", shoulder_x, right_arm_pitch_deg, -5.5 - right_arm_roll_deg, 1.185, 0.048, 0.045),
        )
    else:
        base_outward = 7.5
        arm_specs = (
            ("L", -shoulder_x, left_arm_pitch_deg, base_outward + left_arm_roll_deg, 1.190, 0.053, 0.050),
            ("R", shoulder_x, right_arm_pitch_deg, -base_outward - right_arm_roll_deg, 1.190, 0.053, 0.050),
        )

    for side, sx, pitch, roll, sz, arm_r, hand_r in arm_specs:
        sh_pivot = bpy.data.objects.new(f"{name}_Shoulder{side}", None)
        bpy.context.collection.objects.link(sh_pivot)
        sh_pivot.location = (sx, 0.0, sz)
        sh_pivot.rotation_euler = (math.radians(pitch), math.radians(roll), 0.0)
        sh_pivot.parent = root

        _make_seamless_capsule(
            sh_pivot,
            f"{name}_Arm{side}",
            radius=arm_r,
            cyl_len=0.33,
            loc=(0.0, 0.0, -0.175),
            rot_deg=(0.0, 0.0, 0.0),
            mat=mat_top,
            taper_top=1.02,
            taper_bot=0.92,
        )
        _make_sphere(sh_pivot, f"{name}_Hand{side}", hand_r, (0.0, 0.0, -0.376), mat_skin)

    # ---- Seamless Legs Seated Firmly Inside Grounded Sculpted Shoes (Z = 0.000) ----
    leg_mat = mat_skin if is_female else mat_bottom
    for side, hx, leg_pitch in (("L", -hip_x, stride * 9.0), ("R", hip_x, -stride * 9.0)):
        hip_pivot = bpy.data.objects.new(f"{name}_Hip{side}", None)
        bpy.context.collection.objects.link(hip_pivot)
        hip_pivot.location = (hx, 0.0, 0.70)
        hip_pivot.rotation_euler = (math.radians(leg_pitch), 0.0, 0.0)
        hip_pivot.parent = root

        # Leg extends cleanly INTO the shoe upper so there is zero pinched ankle gap!
        _make_seamless_capsule(
            hip_pivot,
            f"{name}_Leg{side}",
            radius=0.066 if is_female else 0.068,
            cyl_len=0.54,
            loc=(0.0, 0.0, -0.32),
            rot_deg=(0.0, 0.0, 0.0),
            mat=leg_mat,
            taper_top=1.02,
            taper_bot=0.94,
        )
        # Sculpted shoe upper + flush flat grounding sole resting cleanly on Z = 0.000
        _make_bevel_box(
            hip_pivot,
            f"{name}_Shoe{side}",
            (0.118, 0.215, 0.078),
            (0.0, -0.042, -0.647),
            mat_shoe,
            bevel=0.032,
            subsurf_levels=1,
        )
        _make_bevel_box(
            hip_pivot,
            f"{name}_Sole{side}",
            (0.104, 0.194, 0.018),
            (0.0, -0.042, -0.691),
            mat_sole,
            bevel=0.006,
            subsurf_levels=1,
        )

    return root


def _swap_artwork_image(art_base_name: str, image_path: Path) -> None:
    """Replace the Image Texture node on a framed artwork canvas created by build_gallery."""
    if not image_path.exists():
        raise FileNotFoundError(f"Missing girl plate image: {image_path}")
    mat = bpy.data.materials.get(f"Mat_{art_base_name}")
    if mat is None or not mat.use_nodes:
        raise RuntimeError(f"Expected material Mat_{art_base_name} not found in scene")
    for node in mat.node_tree.nodes:
        if node.type == "TEX_IMAGE":
            img = bpy.data.images.load(str(image_path.resolve()), check_existing=False)
            img.colorspace_settings.name = "sRGB"
            node.image = img
            return
    raise RuntimeError(f"No TEX_IMAGE node found in Mat_{art_base_name}")


def build_walk_together_scene(assets_dir: Path | None = None) -> bpy.types.Scene:
    """
    Build the Landing Step 03 scene: both visitors standing warmly close side by side
    in late-afternoon gallery light, admiring a romantic museum filled with her framed
    memory photographs across every wall.
    """
    if assets_dir is None:
        assets_dir = Path(__file__).resolve().parent / "assets" / "cc0_plates"

    scene = build_gallery_scene(preset="late-afternoon", assets_dir=assets_dir)

    # Hang her 4 custom fine-art memory photographs on every wall of the museum
    girl_dir = Path(__file__).resolve().parent / "assets" / "girl_plates"
    _swap_artwork_image("Art_Left2_StillLife", girl_dir / "girl_01_portrait.png")
    _swap_artwork_image("Art_BackHero_Coast", girl_dir / "girl_02_sunset_terrace.png")
    _swap_artwork_image("Art_Left1_Mountain", girl_dir / "girl_03_mountain_morning.png")
    _swap_artwork_image("Art_Room2_Sea", girl_dir / "girl_04_seaside_walk.png")

    # Reposition the oxblood gallery bench gracefully to the right midground
    bench_dx = 0.55
    bench_dy = 1.05
    for obj in list(scene.objects):
        if obj.name.startswith("Bench_"):
            obj.location.x += bench_dx
            obj.location.y += bench_dy

    # Exact 3D center of Art_Left2_StillLife (the floral vase oil painting on the left wall)
    focal_painting = Vector((-3.40, 4.95, 1.58))

    # Place the couple warmly close side by side (~0.63m apart), with her just a gentle
    # step ahead & slightly leaned in with curiosity toward the floral painting while staying right beside him.
    add_gallery_character(
        name="Visitor_Her",
        character_base="female",
        location=(-1.06, 3.06, 0.0),
        gaze_target=focal_painting,
        body_offset_deg=-5.0,      # body angled smoothly toward painting; head locks straight on
        forward_lean_deg=2.5,      # subtle interested lean toward the floral oil painting
        stride=0.45,
        left_arm_pitch_deg=-10.0,  # graceful arms gently tucked forward beside waist (zero clipping)
        left_arm_roll_deg=0.0,
        right_arm_pitch_deg=-10.0,
        right_arm_roll_deg=0.0,
    )

    add_gallery_character(
        name="Visitor_Him",
        character_base="male",
        location=(-0.46, 2.86, 0.0),
        gaze_target=focal_painting,
        body_offset_deg=-4.0,      # standing warmly right beside her, gazing at the same painting
        forward_lean_deg=0.0,
        stride=-0.28,
        left_arm_pitch_deg=5.0,    # relaxed natural arms clearly visible beside jacket
        left_arm_roll_deg=1.0,
        right_arm_pitch_deg=-5.0,
        right_arm_roll_deg=1.5,
    )

    # Coherent lighting: strengthen the warm window fill from the EXACT right-side window
    # direction (no competing secondary shadow direction!) so floor shadows remain crisp and unified.
    win_key_data = bpy.data.lights.new("Window_CoherentFill", type="AREA")
    win_key_data.shape = "RECTANGLE"
    win_key_data.size = 2.1
    win_key_data.size_y = 2.8
    win_key_data.energy = 38.0
    win_key_data.color = kelvin_to_rgb_linear(4400.0)
    win_key = bpy.data.objects.new("Window_CoherentFill", win_key_data)
    scene.collection.objects.link(win_key)
    win_key.location = (3.35, 1.65, 2.25)
    win_key.rotation_euler = (Vector((-0.70, 2.75, 1.10)) - win_key.location).to_track_quat("-Z", "Y").to_euler()

    # Dedicated warm museum gallery spotlight illuminating the focal floral painting
    # they are both admiring, giving it luminous presence and a subtle frame drop shadow
    spot_focal_data = bpy.data.lights.new("Spot_Art_Left2_Focal", type="SPOT")
    spot_focal_data.energy = 78.0
    spot_focal_data.spot_size = math.radians(34.0)
    spot_focal_data.spot_blend = 0.78
    spot_focal_data.shadow_soft_size = 0.16
    spot_focal_data.color = kelvin_to_rgb_linear(4050.0)
    spot_focal = bpy.data.objects.new("Spot_Art_Left2_Focal", spot_focal_data)
    scene.collection.objects.link(spot_focal)
    spot_focal.location = (-1.75, 4.95, 3.68)
    spot_focal.rotation_euler = (focal_painting - spot_focal.location).to_track_quat("-Z", "Y").to_euler()

    # Gentle balanced museum wash on the foreground left mountain piece
    spot_left1_data = bpy.data.lights.new("Spot_Art_Left1", type="SPOT")
    spot_left1_data.energy = 26.0
    spot_left1_data.spot_size = math.radians(44.0)
    spot_left1_data.spot_blend = 0.75
    spot_left1_data.shadow_soft_size = 0.22
    spot_left1_data.color = kelvin_to_rgb_linear(4200.0)
    spot_left1 = bpy.data.objects.new("Spot_Art_Left1", spot_left1_data)
    scene.collection.objects.link(spot_left1)
    spot_left1.location = (-1.70, 2.25, 3.68)
    spot_left1.rotation_euler = (Vector((-3.40, 2.25, 1.58)) - spot_left1.location).to_track_quat("-Z", "Y").to_euler()

    # Editorial 35mm architectural gallery camera (eye height 1.46m, zero roll)
    # Frames both visitors head-to-toe looking left at the illuminated floral painting,
    # full oak floor shadows, glowing Room 2 doorway, back coastal sunset, and full oxblood bench
    cam_obj = scene.camera
    if cam_obj is None:
        cam_data = bpy.data.cameras.new("Cam_WalkTogether")
        cam_obj = bpy.data.objects.new("Cam_WalkTogether", cam_data)
        scene.collection.objects.link(cam_obj)
        scene.camera = cam_obj

    cam_obj.data.lens = 35.0
    cam_obj.data.sensor_width = 36.0
    cam_obj.location = (1.38, -2.15, 1.46)

    target = Vector((-0.42, 3.25, 1.24))
    direction = (target - cam_obj.location).normalized()
    yaw = math.atan2(-direction.x, direction.y)
    pitch = math.asin(max(-0.2, min(0.2, direction.z)))
    cam_obj.rotation_euler = Euler((math.pi * 0.5 + pitch, 0.0, yaw), "XYZ")

    # Crisp f/8.0 photographic depth of field keeping BOTH the couple AND the floral painting sharp
    cam_obj.data.dof.use_dof = True
    cam_obj.data.dof.focus_distance = 5.45
    cam_obj.data.dof.aperture_fstop = 8.0

    scene.view_settings.exposure = 0.04
    return scene
