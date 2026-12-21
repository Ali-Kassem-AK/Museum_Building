"""
Our Museum — Blender Cycles Studio Portrait Builder for the Existing Character Rigs
Reproduces the exact male and female proportions & palette from
apps/web/src/walk/CharacterRig.tsx on a quiet surface-2 (#EFEAE2) gallery backdrop.
"""

from __future__ import annotations

import math
import bpy
from mathutils import Vector


def srgb_to_linear(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))

    def conv(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (conv(r), conv(g), conv(b), 1.0)


def make_matte_material(name: str, hex_color: str, roughness: float = 0.68) -> bpy.types.Material:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = srgb_to_linear(hex_color)
        bsdf.inputs["Roughness"].default_value = roughness
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.18
    return mat


def add_sphere(name: str, radius: float, loc: tuple[float, float, float], mat: bpy.types.Material) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=36, ring_count=20, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return obj


def add_box(
    name: str,
    size: tuple[float, float, float],
    loc: tuple[float, float, float],
    mat: bpy.types.Material,
    bevel: float = 0.025,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 4
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return obj


def add_capsule(
    name: str,
    radius: float,
    cyl_len: float,
    loc: tuple[float, float, float],
    mat: bpy.types.Material,
) -> bpy.types.Object:
    # Build smooth capsule from cylinder + two hemisphere caps along Z (vertical in Blender)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=radius, depth=cyl_len, location=loc)
    cyl = bpy.context.active_object
    cyl.name = name
    cyl.data.materials.append(mat)
    bpy.ops.object.shade_smooth()

    for sign, suffix in ((1, "top"), (-1, "bot")):
        bpy.ops.mesh.primitive_uv_sphere_add(
            segments=32,
            ring_count=16,
            radius=radius,
            location=(loc[0], loc[1], loc[2] + sign * cyl_len * 0.5),
        )
        cap = bpy.context.active_object
        cap.name = f"{name}_{suffix}"
        cap.data.materials.append(mat)
        bpy.ops.object.shade_smooth()
    return cyl


def build_character_portrait_scene(character_base: str) -> bpy.types.Scene:
    """
    Coordinate mapping from Three.js (Y-up, +Z front) -> Blender (Z-up, -Y front):
      Three (x, y, z) -> Blender (x, -z, y)
    """
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        try:
            scene.view_settings.look = "AgX - Base Contrast"
        except Exception:
            pass
    scene.view_settings.exposure = 0.05

    # Studio backdrop in surface-2 (#EFEAE2)
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = srgb_to_linear("#EFEAE2")
        bg.inputs["Strength"].default_value = 0.92

    mat_bg = make_matte_material("StudioSweep", "#EFEAE2", roughness=0.95)
    # Seamless floor + wall sweep behind figure
    bpy.ops.mesh.primitive_plane_add(size=14.0, location=(0.0, 0.0, 0.0))
    floor = bpy.context.active_object
    floor.name = "StudioFloor"
    floor.data.materials.append(mat_bg)

    bpy.ops.mesh.primitive_plane_add(size=14.0, location=(0.0, 2.4, 3.0), rotation=(math.radians(90), 0.0, 0.0))
    back = bpy.context.active_object
    back.name = "StudioBackdrop"
    back.data.materials.append(mat_bg)

    is_female = character_base == "female"
    # Faithful to CharacterRig.tsx palette with matte gallery finish
    mat_skin = make_matte_material("Skin", "#FFE0CC", roughness=0.62)
    mat_top = make_matte_material("Top", "#E86A8A" if is_female else "#5B8EC9", roughness=0.64)
    mat_bottom = make_matte_material("Bottom", "#D9567A" if is_female else "#3E5673", roughness=0.68)
    mat_hair = make_matte_material("Hair", "#4B2E2B" if is_female else "#3B2F2F", roughness=0.72)
    mat_shoe = make_matte_material("Shoe", "#FFF1F4" if is_female else "#2F3A47", roughness=0.62)
    mat_eye = make_matte_material("Eye", "#36262B", roughness=0.32)
    mat_bow = make_matte_material("Bow", "#FFD1DC", roughness=0.55)
    mat_collar = make_matte_material("Collar", "#FFF7F2", roughness=0.65)

    shoulder_x = 0.22 if is_female else 0.25
    hip_x = 0.10 if is_female else 0.11

    # Torso / dress / jacket
    if is_female:
        add_capsule("Torso", 0.16, 0.26, (0.0, 0.0, 1.05), mat_top)
        bpy.ops.mesh.primitive_cone_add(
            vertices=36,
            radius1=0.30,
            radius2=0.16,
            depth=0.42,
            location=(0.0, 0.0, 0.72),
        )
        skirt = bpy.context.active_object
        skirt.name = "Skirt"
        skirt.data.materials.append(mat_bottom)
        bpy.ops.object.shade_smooth()
    else:
        add_box("Torso", (0.42, 0.24, 0.56), (0.0, 0.0, 1.04), mat_top, bevel=0.03)
        add_box("Pelvis", (0.38, 0.22, 0.16), (0.0, 0.0, 0.72), mat_bottom, bevel=0.02)
        add_box("Collar", (0.20, 0.18, 0.06), (0.0, -0.04, 1.31), mat_collar, bevel=0.01)

    # Head + hair + eyes (facing -Y)
    add_sphere("Head", 0.20, (0.0, 0.0, 1.50), mat_skin)

    # Hair dome (upper hemisphere offset slightly back in +Y)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=36, ring_count=20, radius=0.212, location=(0.0, 0.02, 1.545))
    hair = bpy.context.active_object
    hair.name = "HairCap"
    hair.scale = (1.0, 1.0, 0.88)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    hair.data.materials.append(mat_hair)
    bpy.ops.object.shade_smooth()

    if is_female:
        add_box("BackHair", (0.30, 0.12, 0.28), (0.0, 0.14, 1.41), mat_hair, bevel=0.035)
        add_sphere("HairBow", 0.075, (0.0, 0.10, 1.68), mat_bow)

    add_sphere("EyeL", 0.026, (-0.068, -0.18, 1.51), mat_eye)
    add_sphere("EyeR", 0.026, (0.068, -0.18, 1.51), mat_eye)

    # Arms
    for side, sx in (("L", -shoulder_x), ("R", shoulder_x)):
        add_capsule(f"Arm{side}", 0.06, 0.34, (sx, 0.0, 1.02), mat_top)
        add_sphere(f"Hand{side}", 0.058, (sx, 0.0, 0.80), mat_skin)

    # Legs + shoes
    leg_mat = mat_skin if is_female else mat_bottom
    for side, hx in (("L", -hip_x), ("R", hip_x)):
        add_capsule(f"Leg{side}", 0.074, 0.44, (hx, 0.0, 0.42), leg_mat)
        add_box(f"Shoe{side}", (0.13, 0.21, 0.10), (hx, -0.04, 0.08), mat_shoe, bevel=0.02)

    # Rotate character gently 14 deg for warm three-quarter portrait depth
    bpy.ops.object.select_all(action="DESELECT")
    for obj in scene.objects:
        if obj.name not in ("StudioFloor", "StudioBackdrop"):
            obj.select_set(True)
    pivot_angle = math.radians(-14 if is_female else 14)
    for obj in bpy.context.selected_objects:
        x, y, z = obj.location
        ca, sa = math.cos(pivot_angle), math.sin(pivot_angle)
        obj.location = (x * ca - y * sa, x * sa + y * ca, z)
        obj.rotation_euler.z += pivot_angle

    # Soft 4500K museum skylight key + gentle fill + rim separation
    key_data = bpy.data.lights.new("KeyLight", type="AREA")
    key_data.energy = 110.0
    key_data.shape = "RECTANGLE"
    key_data.size = 2.6
    key_data.size_y = 2.2
    key_data.color = (1.0, 0.94, 0.87)
    key_obj = bpy.data.objects.new("KeyLight", key_data)
    scene.collection.objects.link(key_obj)
    key_obj.location = (1.8, -2.2, 2.8)
    key_obj.rotation_euler = (Vector((0.0, 0.0, 1.0)) - key_obj.location).to_track_quat("-Z", "Y").to_euler()

    fill_data = bpy.data.lights.new("FillLight", type="AREA")
    fill_data.energy = 42.0
    fill_data.shape = "RECTANGLE"
    fill_data.size = 3.2
    fill_data.size_y = 2.4
    fill_data.color = (0.96, 0.95, 0.94)
    fill_obj = bpy.data.objects.new("FillLight", fill_data)
    scene.collection.objects.link(fill_obj)
    fill_obj.location = (-2.2, -1.6, 1.8)
    fill_obj.rotation_euler = (Vector((0.0, 0.0, 1.0)) - fill_obj.location).to_track_quat("-Z", "Y").to_euler()

    # 50mm portrait camera framed full-body with generous studio headroom
    cam_data = bpy.data.cameras.new("PortraitCam")
    cam_data.lens = 52.0
    cam_obj = bpy.data.objects.new("PortraitCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, -3.15, 0.98)
    target = Vector((0.0, 0.0, 0.90))
    cam_obj.rotation_euler = (target - cam_obj.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    return scene
