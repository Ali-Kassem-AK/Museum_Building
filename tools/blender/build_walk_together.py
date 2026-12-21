"""
Our Museum — Reproducible Blender 5.3 "Walk Together" Gallery Scene Builder
Builds a sunlit architectural gallery scene with the two stylized Our Museum
characters (male & female) walking side by side admiring framed CC0 artworks,
for Landing Step 03 ("Share a private link" / "Walk side by side").

Matches the exact quiet-gallery design system (paper #F7F4EE, surface-2 #EFEAE2,
ink #1D1B19, single oxblood #8E2F2F bench cushion, matte plaster & pale oak).
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Tuple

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
    bpy.ops.object.shade_smooth()
    obj.parent = parent
    return obj


def _make_capsule(
    parent: bpy.types.Object,
    name: str,
    radius: float,
    cyl_len: float,
    loc: Tuple[float, float, float],
    rot_deg: Tuple[float, float, float],
    mat: bpy.types.Material,
) -> bpy.types.Object:
    pivot = bpy.data.objects.new(f"{name}_Pivot", None)
    bpy.context.collection.objects.link(pivot)
    pivot.location = loc
    pivot.rotation_euler = tuple(math.radians(a) for a in rot_deg)
    pivot.parent = parent

    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=radius, depth=cyl_len, location=(0.0, 0.0, 0.0))
    cyl = _add_mesh_part(pivot, bpy.context.active_object, mat)
    cyl.name = name

    for sign, suffix in ((1, "Top"), (-1, "Bot")):
        bpy.ops.mesh.primitive_uv_sphere_add(
            segments=40,
            ring_count=20,
            radius=radius,
            location=(0.0, 0.0, sign * cyl_len * 0.5),
        )
        cap = _add_mesh_part(pivot, bpy.context.active_object, mat)
        cap.name = f"{name}_{suffix}"
    return pivot


def _make_sphere(
    parent: bpy.types.Object,
    name: str,
    radius: float,
    loc: Tuple[float, float, float],
    mat: bpy.types.Material,
    scale: Tuple[float, float, float] = (1.0, 1.0, 1.0),
    rot_deg: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=44, ring_count=24, radius=radius, location=loc)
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
    return _add_mesh_part(parent, obj, mat)


def add_gallery_character(
    name: str,
    character_base: str,
    location: Tuple[float, float, float],
    yaw_deg: float,
    head_turn_deg: float = 0.0,
    head_pitch_deg: float = 0.0,
    stride: float = 0.0,
    left_arm_pitch_deg: float = 0.0,
    left_arm_roll_deg: float = 0.0,
    right_arm_pitch_deg: float = 0.0,
    right_arm_roll_deg: float = 0.0,
) -> bpy.types.Object:
    """
    Build a smooth, sculptural matte-finished Our Museum character (default front = -Y).
    Grounded cleanly at Z = 0.0 with natural tailored proportions matching CharacterRig.tsx.
    """
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    root.location = location
    root.rotation_euler = (0.0, 0.0, math.radians(yaw_deg))

    is_female = character_base == "female"

    # Harmonized quiet-gallery matte ceramic/cloth finishes matching CharacterRig identity
    mat_skin = make_matte_material(f"{name}_Skin", "#F5D2B8", roughness=0.56, specular=0.20)
    mat_top = make_matte_material(
        f"{name}_Top",
        "#C86B7C" if is_female else "#52769E",
        roughness=0.78,
        specular=0.12,
        bump_scale=75.0,
        bump_strength=0.018,
    )
    mat_bottom = make_matte_material(
        f"{name}_Bottom",
        "#B5586B" if is_female else "#394C62",
        roughness=0.80,
        specular=0.10,
        bump_scale=75.0,
        bump_strength=0.018,
    )
    mat_hair = make_matte_material(
        f"{name}_Hair",
        "#472D28" if is_female else "#352A28",
        roughness=0.66,
        specular=0.22,
    )
    mat_shoe = make_matte_material(
        f"{name}_Shoe",
        "#F2EAE2" if is_female else "#2B323B",
        roughness=0.55,
        specular=0.22,
    )
    mat_eye = make_matte_material(f"{name}_Eye", "#2A2022", roughness=0.24, specular=0.42)
    mat_bow = make_matte_material(f"{name}_Bow", "#F4ECE8", roughness=0.64, specular=0.14)
    mat_collar = make_matte_material(f"{name}_Collar", "#F7F4EE", roughness=0.72, specular=0.14)

    shoulder_x = 0.184 if is_female else 0.214
    hip_x = 0.084 if is_female else 0.096

    # Torso / Dress / Tailored Jacket (seamless single-form sculptural silhouettes)
    if is_female:
        # Smooth sculpted bodice melting cleanly into flared A-line skirt
        _make_capsule(root, f"{name}_Bodice", 0.148, 0.24, (0.0, 0.0, 1.07), (0.0, 0.0, 0.0), mat_top)
        bpy.ops.mesh.primitive_cone_add(
            vertices=64,
            radius1=0.285,
            radius2=0.145,
            depth=0.49,
            location=(0.0, 0.0, 0.685),
        )
        skirt = _add_mesh_part(root, bpy.context.active_object, mat_bottom)
        skirt.name = f"{name}_Skirt"
        # Soft sculptural sash belt
        bpy.ops.mesh.primitive_torus_add(
            major_segments=56,
            minor_segments=20,
            major_radius=0.150,
            minor_radius=0.017,
            location=(0.0, 0.0, 0.92),
        )
        waist = _add_mesh_part(root, bpy.context.active_object, mat_bow)
        waist.name = f"{name}_Waistband"
    else:
        # Single continuous tailored jacket torso (subdivided rounded form — zero seam ridges!)
        jacket = _make_bevel_box(root, f"{name}_JacketBody", (0.36, 0.22, 0.56), (0.0, 0.0, 1.02), mat_top, bevel=0.075)
        sub = jacket.modifiers.new("Subsurf", "SUBSURF")
        sub.levels = 2
        sub.render_levels = 2
        pelvis = _make_bevel_box(root, f"{name}_Pelvis", (0.32, 0.20, 0.17), (0.0, 0.0, 0.72), mat_bottom, bevel=0.055)
        sub_p = pelvis.modifiers.new("Subsurf", "SUBSURF")
        sub_p.levels = 2
        sub_p.render_levels = 2
        # Clean shirt collar peeking gently above jacket neckline
        bpy.ops.mesh.primitive_torus_add(
            major_segments=48,
            minor_segments=18,
            major_radius=0.092,
            minor_radius=0.020,
            location=(0.0, 0.0, 1.305),
        )
        collar = _add_mesh_part(root, bpy.context.active_object, mat_collar)
        collar.name = f"{name}_Collar"

    # Neck
    _make_capsule(root, f"{name}_Neck", 0.052, 0.09, (0.0, 0.0, 1.345), (0.0, 0.0, 0.0), mat_skin)

    # Head assembly with natural gaze turn & slight upward tilt toward paintings
    head_pivot = bpy.data.objects.new(f"{name}_HeadPivot", None)
    bpy.context.collection.objects.link(head_pivot)
    head_pivot.location = (0.0, 0.0, 1.495)
    head_pivot.rotation_euler = (math.radians(head_pitch_deg), 0.0, math.radians(head_turn_deg))
    head_pivot.parent = root

    _make_sphere(head_pivot, f"{name}_Head", 0.192, (0.0, 0.0, 0.0), mat_skin)

    if is_female:
        # Seamless smooth hair dome + flowing teardrop sweep & refined cream ribbon
        _make_sphere(head_pivot, f"{name}_HairCap", 0.205, (0.0, 0.020, 0.042), mat_hair, scale=(1.01, 1.02, 0.91))
        _make_sphere(head_pivot, f"{name}_HairSweep", 0.168, (0.0, 0.098, -0.055), mat_hair, scale=(1.00, 0.76, 1.15), rot_deg=(12.0, 0.0, 0.0))
        _make_sphere(head_pivot, f"{name}_HairTail", 0.116, (0.0, 0.162, -0.175), mat_hair, scale=(0.94, 0.65, 1.35), rot_deg=(18.0, 0.0, 0.0))
        # Subtle sculptural cream ribbon knot clearly visible at the back-top of the hair sweep
        _make_sphere(head_pivot, f"{name}_BowL", 0.046, (-0.038, 0.196, 0.035), mat_bow, scale=(1.25, 0.50, 0.78), rot_deg=(12.0, 0.0, 18.0))
        _make_sphere(head_pivot, f"{name}_BowR", 0.046, (0.038, 0.196, 0.035), mat_bow, scale=(1.25, 0.50, 0.78), rot_deg=(12.0, 0.0, -18.0))
        _make_sphere(head_pivot, f"{name}_BowKnot", 0.024, (0.0, 0.204, 0.035), mat_bow)
    else:
        # Clean seamless sculpted hair cap (zero sharp nape protrusions)
        _make_sphere(head_pivot, f"{name}_HairCap", 0.204, (0.0, 0.022, 0.046), mat_hair, scale=(1.01, 1.03, 0.90))
        _make_sphere(head_pivot, f"{name}_HairCrown", 0.186, (0.0, 0.032, 0.072), mat_hair, scale=(0.98, 1.02, 0.76))

    _make_sphere(head_pivot, f"{name}_EyeL", 0.023, (-0.064, -0.174, 0.010), mat_eye)
    _make_sphere(head_pivot, f"{name}_EyeR", 0.023, (0.064, -0.174, 0.010), mat_eye)

    # Arms: keep female's graceful tucked museum-visitor posture exact;
    # keep male's arms cleanly outward beside his jacket (Ry(+deg) -> -X outward for Left arm;
    # Ry(-deg) -> +X outward for Right arm).
    if is_female:
        arm_specs = (
            ("L", -shoulder_x, left_arm_pitch_deg, -5.0 + left_arm_roll_deg, 1.185, 0.052, 0.049),
            ("R", shoulder_x, right_arm_pitch_deg, 5.0 + right_arm_roll_deg, 1.185, 0.052, 0.049),
        )
    else:
        base_outward = 8.0
        arm_specs = (
            ("L", -shoulder_x, left_arm_pitch_deg, base_outward + left_arm_roll_deg, 1.19, 0.053, 0.050),
            ("R", shoulder_x, right_arm_pitch_deg, -base_outward - right_arm_roll_deg, 1.19, 0.053, 0.050),
        )
    for side, sx, pitch, roll, sz, arm_r, hand_r in arm_specs:
        sh_pivot = bpy.data.objects.new(f"{name}_Shoulder{side}", None)
        bpy.context.collection.objects.link(sh_pivot)
        sh_pivot.location = (sx, 0.0, sz)
        sh_pivot.rotation_euler = (math.radians(pitch), math.radians(roll), 0.0)
        sh_pivot.parent = root

        _make_capsule(sh_pivot, f"{name}_Arm{side}", arm_r, 0.34, (0.0, 0.0, -0.175), (0.0, 0.0, 0.0), mat_top)
        _make_sphere(sh_pivot, f"{name}_Hand{side}", hand_r, (0.0, 0.0, -0.382), mat_skin)

    # Legs tucked seamlessly into pelvis + grounded shoes (bottom of shoe touches Z = 0.000)
    leg_mat = mat_skin if is_female else mat_bottom
    for side, hx, leg_pitch in (("L", -hip_x, stride * 10.0), ("R", hip_x, -stride * 10.0)):
        hip_pivot = bpy.data.objects.new(f"{name}_Hip{side}", None)
        bpy.context.collection.objects.link(hip_pivot)
        hip_pivot.location = (hx, 0.0, 0.70)
        hip_pivot.rotation_euler = (math.radians(leg_pitch), 0.0, 0.0)
        hip_pivot.parent = root

        _make_capsule(hip_pivot, f"{name}_Leg{side}", 0.068, 0.49, (0.0, 0.0, -0.295), (0.0, 0.0, 0.0), leg_mat)
        _make_bevel_box(
            hip_pivot,
            f"{name}_Shoe{side}",
            (0.118, 0.215, 0.090),
            (0.0, -0.042, -0.655),
            mat_shoe,
            bevel=0.028,
        )

    return root


def build_walk_together_scene(assets_dir: Path | None = None) -> bpy.types.Scene:
    """
    Build the Landing Step 03 scene: two visitors walking side by side through
    their sunlit private museum, admiring framed CC0 works.
    """
    if assets_dir is None:
        assets_dir = Path(__file__).resolve().parent / "assets" / "cc0_plates"

    scene = build_gallery_scene(preset="late-afternoon", assets_dir=assets_dir)

    # Position the oxblood gallery bench gracefully in the right midground so both
    # the entire bench and the entire back coastal painting are cleanly framed with breathing room.
    bench_dx = 0.55
    bench_dy = 1.05
    for obj in list(scene.objects):
        if obj.name.startswith("Bench_"):
            obj.location.x += bench_dx
            obj.location.y += bench_dy

    # Place the couple side by side in the sunlit midground aisle, head-to-toe in frame
    # with long golden window shadows stretching across the pale oak floor.
    # (Default character front = -Y, so yaw=180 faces +Y; local -X is viewer's right, +X is viewer's left)
    add_gallery_character(
        name="Visitor_Her",
        character_base="female",
        location=(-0.90, 2.75, 0.0),
        yaw_deg=158.0,          # facing forward-left toward the framed paintings & glowing doorway
        head_turn_deg=-22.0,    # softly glanced toward him & the inner gallery room
        head_pitch_deg=3.0,
        stride=0.42,
        left_arm_pitch_deg=8.0,
        left_arm_roll_deg=-4.0,
        right_arm_pitch_deg=-2.0,
        right_arm_roll_deg=10.0,
    )

    add_gallery_character(
        name="Visitor_Him",
        character_base="male",
        location=(-0.18, 2.58, 0.0),
        yaw_deg=168.0,          # walking alongside her toward the sunlit doorway & gallery walls
        head_turn_deg=22.0,     # warmly turned toward her & the framed artworks
        head_pitch_deg=4.0,
        stride=-0.38,
        left_arm_pitch_deg=8.0,    # outer arm (viewer's right): natural relaxed swing fully visible
        left_arm_roll_deg=2.0,     # cleanly outside jacket
        right_arm_pitch_deg=-6.0,  # inner arm (viewer's left, closest to her): gently forward
        right_arm_roll_deg=3.0,    # cleanly outside jacket toward her
    )

    # Subtle warm grazing light from the tall right windows so both characters have
    # luminous warm edge sculpting and soft realistic floor shadows
    rim_data = bpy.data.lights.new("Couple_WarmKey", type="AREA")
    rim_data.shape = "RECTANGLE"
    rim_data.size = 2.0
    rim_data.size_y = 2.4
    rim_data.energy = 32.0
    rim_data.color = kelvin_to_rgb_linear(4350.0)
    rim_obj = bpy.data.objects.new("Couple_WarmKey", rim_data)
    scene.collection.objects.link(rim_obj)
    rim_obj.location = (2.15, 1.35, 2.55)
    rim_obj.rotation_euler = (Vector((-0.55, 2.65, 1.10)) - rim_obj.location).to_track_quat("-Z", "Y").to_euler()

    # Dedicated museum picture spotlights grazing the left midground artworks
    for sp_name, y_pos in (("Spot_Art_Left1", 2.25), ("Spot_Art_Left2", 4.95)):
        sp_data = bpy.data.lights.new(sp_name, type="SPOT")
        sp_data.energy = 30.0
        sp_data.spot_size = math.radians(44.0)
        sp_data.spot_blend = 0.72
        sp_data.shadow_soft_size = 0.22
        sp_data.color = kelvin_to_rgb_linear(4200.0)
        sp_obj = bpy.data.objects.new(sp_name, sp_data)
        scene.collection.objects.link(sp_obj)
        sp_obj.location = (-1.65, y_pos, 3.65)
        sp_obj.rotation_euler = (Vector((-3.40, y_pos, 1.58)) - sp_obj.location).to_track_quat("-Z", "Y").to_euler()

    # Editorial gallery camera pulled back so both characters appear head-to-toe with full oak floor
    # shadows, complete framed artworks on left & back walls, glowing doorway portal, and full oxblood bench
    cam_obj = scene.camera
    if cam_obj is None:
        cam_data = bpy.data.cameras.new("Cam_WalkTogether")
        cam_obj = bpy.data.objects.new("Cam_WalkTogether", cam_data)
        scene.collection.objects.link(cam_obj)
        scene.camera = cam_obj

    cam_obj.data.lens = 35.0
    cam_obj.data.sensor_width = 36.0
    cam_obj.location = (1.38, -2.15, 1.46)

    target = Vector((-0.38, 3.20, 1.24))
    direction = (target - cam_obj.location).normalized()
    yaw = math.atan2(-direction.x, direction.y)
    pitch = math.asin(max(-0.2, min(0.2, direction.z)))
    cam_obj.rotation_euler = Euler((math.pi * 0.5 + pitch, 0.0, yaw), "XYZ")

    # Gentle photographic depth of field focused squarely on the couple (~5.05m)
    cam_obj.data.dof.use_dof = True
    cam_obj.data.dof.focus_distance = 5.05
    cam_obj.data.dof.aperture_fstop = 6.3

    scene.view_settings.exposure = 0.03
    return scene
