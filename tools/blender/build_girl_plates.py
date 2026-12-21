"""
Our Museum — Reproducible Blender 5.3 "Her Memory Photographs" Plate Renderer
Renders 4 warm, romantic, shallow-DOF fine-art memory photographs of our stylized
female visitor character in sunlit scenic moments, to hang inside the framed
artworks of the Landing Step 03 "Walk Together" gallery render.

Usage:
  blender --background --python tools/blender/build_girl_plates.py
"""

from __future__ import annotations

import math
import sys
import time
from pathlib import Path
from typing import Tuple

import bpy
from mathutils import Euler, Vector

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from build_gallery import (  # noqa: E402
    add_box,
    clear_scene,
    hex_to_linear_rgba,
    kelvin_to_rgb_linear,
    make_matte_material,
)
from build_walk_together import (  # noqa: E402
    _add_mesh_part,
    _make_bevel_box,
    _make_dress_skirt,
    _make_sculpted_ponytail,
    _make_seamless_capsule,
    _make_sphere,
)


def configure_plate_cycles(scene: bpy.types.Scene, width: int, height: int, samples: int = 112) -> None:
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.refresh_devices()
            gpus = [d for d in prefs.devices if d.type == backend]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == backend
                scene.cycles.device = "GPU"
                break
        except Exception:
            continue

    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        try:
            scene.view_settings.look = "AgX - Base Contrast"
        except Exception:
            pass

    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"


def make_emissive_backdrop_material(name: str, image_path: Path, strength: float = 1.05) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    tex = nt.nodes.new("ShaderNodeTexImage")

    img = bpy.data.images.load(str(image_path), check_existing=True)
    img.colorspace_settings.name = "sRGB"
    tex.image = img
    tex.extension = "EXTEND"

    emit.inputs["Strength"].default_value = strength
    nt.links.new(tex.outputs["Color"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return mat


def add_backdrop_plane(
    name: str,
    image_path: Path,
    location: Tuple[float, float, float],
    width: float,
    height: float,
    strength: float = 1.05,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=location, rotation=(math.radians(90.0), 0.0, 0.0))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (width, height, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mat = make_emissive_backdrop_material(f"Mat_{name}", image_path, strength=strength)
    obj.data.materials.append(mat)
    # Prevent backdrop plane from casting shadows
    if hasattr(obj, "visible_shadow"):
        obj.visible_shadow = False
    return obj


def build_girl_subject(
    name: str = "GirlSubject",
    location: Tuple[float, float, float] = (0.0, 0.0, 0.0),
    yaw_deg: float = 0.0,
    head_turn_deg: float = 0.0,
    head_pitch_deg: float = 0.0,
    head_tilt_deg: float = 0.0,
    left_arm_deg: Tuple[float, float] = (0.0, 8.0),
    right_arm_deg: Tuple[float, float] = (0.0, -8.0),
    stride: float = 0.25,
    dress_hex: str = "#C86B7C",
    skirt_hex: str = "#B5586B",
) -> bpy.types.Object:
    """
    Build our exact sculpted female character facing -Y (toward camera at -Y).
    Includes soft rosy cheeks and a subtle warm smile curve for close-up portraits.
    """
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    root.location = location
    root.rotation_euler = (0.0, 0.0, math.radians(yaw_deg))

    mat_skin = make_matte_material(f"{name}_Skin", "#F5D2B8", roughness=0.52, specular=0.22)
    mat_blush = make_matte_material(f"{name}_Blush", "#E89B96", roughness=0.65, specular=0.14)
    mat_top = make_matte_material(f"{name}_Top", dress_hex, roughness=0.76, specular=0.12, bump_scale=85.0, bump_strength=0.015)
    mat_bottom = make_matte_material(f"{name}_Bottom", skirt_hex, roughness=0.78, specular=0.10, bump_scale=85.0, bump_strength=0.015)
    mat_hair = make_matte_material(f"{name}_Hair", "#472D28", roughness=0.62, specular=0.24)
    mat_shoe = make_matte_material(f"{name}_Shoe", "#F2EAE2", roughness=0.52, specular=0.22)
    mat_sole = make_matte_material(f"{name}_Sole", "#D8CFC4", roughness=0.75, specular=0.10)
    mat_eye = make_matte_material(f"{name}_Eye", "#241B1D", roughness=0.18, specular=0.55)
    mat_bow = make_matte_material(f"{name}_Bow", "#F5EFEA", roughness=0.62, specular=0.14)

    # Seamless bodice + dress skirt + cream sash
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

    # Neck
    _make_seamless_capsule(root, f"{name}_Neck", 0.052, 0.10, (0.0, 0.0, 1.35), (0.0, 0.0, 0.0), mat_skin)

    # Head with natural turn, pitch & warm tilt
    head_pivot = bpy.data.objects.new(f"{name}_HeadPivot", None)
    bpy.context.collection.objects.link(head_pivot)
    head_pivot.location = (0.0, 0.0, 1.495)
    head_pivot.rotation_euler = (
        math.radians(head_pitch_deg),
        math.radians(head_tilt_deg),
        math.radians(head_turn_deg),
    )
    head_pivot.parent = root

    _make_sphere(head_pivot, f"{name}_Head", 0.192, (0.0, 0.0, 0.0), mat_skin)
    hair_cap = _make_sphere(head_pivot, f"{name}_HairCap", 0.205, (0.0, 0.020, 0.042), mat_hair, scale=(1.01, 1.02, 0.91))
    sub_h = hair_cap.modifiers.new("Subsurf", "SUBSURF")
    sub_h.levels = 2
    sub_h.render_levels = 2
    _make_sculpted_ponytail(head_pivot, f"{name}_Ponytail", mat_hair, mat_bow)

    # Expressive eyes + soft warm rosy cheeks (clean timeless figurine finish)
    _make_sphere(head_pivot, f"{name}_EyeL", 0.022, (-0.062, -0.175, 0.012), mat_eye)
    _make_sphere(head_pivot, f"{name}_EyeR", 0.022, (0.062, -0.175, 0.012), mat_eye)
    _make_sphere(head_pivot, f"{name}_CheekL", 0.026, (-0.092, -0.167, -0.022), mat_blush, scale=(1.2, 0.42, 0.68))
    _make_sphere(head_pivot, f"{name}_CheekR", 0.026, (0.092, -0.167, -0.022), mat_blush, scale=(1.2, 0.42, 0.68))

    # Seamless arms
    shoulder_x = 0.180
    for side, sx, (pitch, roll) in (("L", -shoulder_x, left_arm_deg), ("R", shoulder_x, right_arm_deg)):
        sh_pivot = bpy.data.objects.new(f"{name}_Shoulder{side}", None)
        bpy.context.collection.objects.link(sh_pivot)
        sh_pivot.location = (sx, 0.0, 1.185)
        sh_pivot.rotation_euler = (math.radians(pitch), math.radians(roll), 0.0)
        sh_pivot.parent = root

        _make_seamless_capsule(
            sh_pivot,
            f"{name}_Arm{side}",
            radius=0.048,
            cyl_len=0.33,
            loc=(0.0, 0.0, -0.175),
            rot_deg=(0.0, 0.0, 0.0),
            mat=mat_top,
            taper_top=1.02,
            taper_bot=0.92,
        )
        _make_sphere(sh_pivot, f"{name}_Hand{side}", 0.045, (0.0, 0.0, -0.376), mat_skin)

    # Legs + grounded shoes
    hip_x = 0.082
    for side, hx, leg_pitch in (("L", -hip_x, stride * 10.0), ("R", hip_x, -stride * 10.0)):
        hip_pivot = bpy.data.objects.new(f"{name}_Hip{side}", None)
        bpy.context.collection.objects.link(hip_pivot)
        hip_pivot.location = (hx, 0.0, 0.70)
        hip_pivot.rotation_euler = (math.radians(leg_pitch), 0.0, 0.0)
        hip_pivot.parent = root

        _make_seamless_capsule(hip_pivot, f"{name}_Leg{side}", 0.066, 0.54, (0.0, 0.0, -0.32), (0.0, 0.0, 0.0), mat_skin, taper_top=1.02, taper_bot=0.94)
        _make_bevel_box(hip_pivot, f"{name}_Shoe{side}", (0.118, 0.215, 0.078), (0.0, -0.042, -0.647), mat_shoe, bevel=0.032, subsurf_levels=1)
        _make_bevel_box(hip_pivot, f"{name}_Sole{side}", (0.104, 0.194, 0.018), (0.0, -0.042, -0.691), mat_sole, bevel=0.006, subsurf_levels=1)

    return root


def setup_world_and_camera(
    scene: bpy.types.Scene,
    world_hex: str,
    world_strength: float,
    cam_loc: Tuple[float, float, float],
    cam_target: Tuple[float, float, float],
    lens: float,
    fstop: float,
    exposure: float = 0.0,
) -> bpy.types.Object:
    world = bpy.data.worlds.new("PlateWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = hex_to_linear_rgba(world_hex)
        bg.inputs["Strength"].default_value = world_strength

    cam_data = bpy.data.cameras.new("PlateCam")
    cam_data.lens = lens
    cam_data.sensor_width = 36.0
    cam_obj = bpy.data.objects.new("PlateCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = cam_loc
    direction = (Vector(cam_target) - Vector(cam_loc)).normalized()
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    cam_data.dof.use_dof = True
    cam_data.dof.focus_distance = (Vector(cam_target) - Vector(cam_loc)).length
    cam_data.dof.aperture_fstop = fstop

    scene.camera = cam_obj
    scene.view_settings.exposure = exposure
    return cam_obj


def add_area_light(
    scene: bpy.types.Scene,
    name: str,
    loc: Tuple[float, float, float],
    target: Tuple[float, float, float],
    energy: float,
    kelvin: float,
    size: float = 2.0,
    size_y: float = 2.0,
) -> bpy.types.Object:
    data = bpy.data.lights.new(name, type="AREA")
    data.shape = "RECTANGLE"
    data.size = size
    data.size_y = size_y
    data.energy = energy
    data.color = kelvin_to_rgb_linear(kelvin)
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return obj


def add_blossom_branch(parent: bpy.types.Object, start_loc: Tuple[float, float, float]) -> None:
    """Delicate soft botanical sprig framing the upper corner of her portrait."""
    mat_stem = make_matte_material("Mat_Stem", "#5B4A3E", roughness=0.80)
    mat_leaf = make_matte_material("Mat_Leaf", "#6B8263", roughness=0.72)
    mat_petal1 = make_matte_material("Mat_PetalCream", "#F7EDE6", roughness=0.65)
    mat_petal2 = make_matte_material("Mat_PetalBlush", "#E6B2B8", roughness=0.65)

    anchor = bpy.data.objects.new("BlossomSprig", None)
    bpy.context.collection.objects.link(anchor)
    anchor.location = start_loc
    anchor.parent = parent

    _make_seamless_capsule(anchor, "StemMain", 0.012, 0.72, (0.28, 0.0, -0.14), (0.0, 62.0, 0.0), mat_stem, taper_top=1.0, taper_bot=0.65)
    blossom_pts = [
        (0.08, -0.02, -0.04, 0.042, mat_petal1),
        (0.18, -0.04, -0.10, 0.048, mat_petal2),
        (0.28, -0.01, -0.16, 0.040, mat_petal1),
        (0.38, -0.03, -0.22, 0.046, mat_petal2),
        (0.49, -0.02, -0.27, 0.036, mat_petal1),
        (0.22, 0.02, -0.03, 0.034, mat_petal1),
    ]
    for i, (bx, by, bz, br, mat_p) in enumerate(blossom_pts):
        _make_sphere(anchor, f"Blossom_{i}", br, (bx, by, bz), mat_p, scale=(1.15, 0.80, 0.95))
    leaf_pts = [
        (0.14, 0.02, -0.12, 24.0),
        (0.32, 0.02, -0.10, -18.0),
        (0.44, 0.02, -0.20, 32.0),
    ]
    for i, (lx, ly, lz, rot_z) in enumerate(leaf_pts):
        _make_sphere(anchor, f"Leaf_{i}", 0.038, (lx, ly, lz), mat_leaf, scale=(1.45, 0.45, 0.70), rot_deg=(0.0, 0.0, rot_z))


def render_plate_01_focal_portrait(cc0_dir: Path, out_path: Path) -> None:
    """
    PORTRAIT (900x1260) — Goes in Art_Left2_StillLife (the focal portrait BOTH visitors admire!).
    Warm sunlit Mediterranean garden archway portrait of Her framed by cream limestone
    and delicate blush/ivory floral sprigs against a soft golden bokeh garden backdrop.
    """
    clear_scene()
    scene = bpy.context.scene

    # Soft sunlit limestone archway framing her closely + dreamy golden floral bokeh behind
    mat_plaster = make_matte_material("ArchPlaster", "#F4ECE0", roughness=0.88, specular=0.14)
    add_box("TerraceFloor", (0.0, 0.2, -0.05), (6.0, 4.0, 0.10), mat_plaster)
    add_box("ArchPierLeft", (-0.88, 0.42, 1.35), (0.55, 0.40, 2.70), mat_plaster, bevel_width=0.018)
    add_box("ArchPierRight", (0.94, 0.42, 1.35), (0.55, 0.40, 2.70), mat_plaster, bevel_width=0.018)
    add_box("ArchLintel", (0.03, 0.42, 2.26), (2.40, 0.40, 0.45), mat_plaster, bevel_width=0.018)

    # Rich painterly golden floral backdrop softly defocused through the archway
    add_backdrop_plane("Backdrop_WarmGarden", cc0_dir / "plate_05_floral_vase.jpg", (0.0, 3.8, 1.32), 4.6, 6.2, strength=0.92)

    # Her standing gracefully in golden 3/4 portrait pose looking warmly toward camera
    girl = build_girl_subject(
        name="Girl_Portrait",
        location=(-0.03, -0.04, 0.0),
        yaw_deg=-14.0,
        head_turn_deg=12.0,
        head_pitch_deg=-2.0,
        head_tilt_deg=4.0,
        left_arm_deg=(-10.0, 9.0),
        right_arm_deg=(6.0, -9.0),
        stride=0.18,
    )
    # Delicate foreground blossom sprig softly tucked into the top-left archway corner
    add_blossom_branch(girl, (-0.62, -0.52, 2.02))

    # Golden late-afternoon portrait lighting (warm key + luminous hair rim + soft bounce fill)
    add_area_light(scene, "Key_Golden", (-1.85, -1.75, 2.35), (0.0, 0.0, 1.25), energy=150.0, kelvin=4150.0, size=2.2, size_y=2.4)
    add_area_light(scene, "Rim_Sunset", (1.60, 1.45, 2.20), (0.0, 0.0, 1.38), energy=135.0, kelvin=3450.0, size=1.8, size_y=1.8)
    add_area_light(scene, "Fill_Soft", (2.10, -1.95, 1.55), (0.0, 0.0, 1.20), energy=52.0, kelvin=5600.0, size=2.8, size_y=2.4)

    setup_world_and_camera(
        scene,
        world_hex="#F5E6D3",
        world_strength=0.45,
        cam_loc=(0.05, -2.55, 1.24),
        cam_target=(-0.02, 0.0, 1.18),
        lens=52.0,
        fstop=2.2,
        exposure=0.06,
    )
    configure_plate_cycles(scene, 900, 1260, samples=112)
    scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)


def render_plate_02_sunset_terrace(cc0_dir: Path, out_path: Path) -> None:
    """
    LANDSCAPE 3:2 (1350x900) — Goes in Art_BackHero_Coast (above the oxblood bench!).
    Wide romantic golden-hour seaside overlook with Her beside a warm stone balustrade
    admiring the sunset sea.
    """
    clear_scene()
    scene = bpy.context.scene

    mat_stone = make_matte_material("TerraceStone", "#E5DDD1", roughness=0.82, specular=0.16, bump_scale=28.0, bump_strength=0.03)
    mat_cap = make_matte_material("BalustradeCap", "#EFE9DF", roughness=0.76, specular=0.18)
    add_box("PromenadeFloor", (0.0, 0.0, -0.05), (9.0, 4.5, 0.10), mat_stone)
    # Warm stone seaside parapet wall behind her
    add_box("ParapetWall", (0.0, 0.92, 0.36), (9.0, 0.24, 0.72), mat_stone, bevel_width=0.01)
    add_box("ParapetCap", (0.0, 0.92, 0.75), (9.0, 0.32, 0.08), mat_cap, bevel_width=0.012)

    add_backdrop_plane("Backdrop_SunsetSea", cc0_dir / "plate_01_coast.jpg", (0.0, 6.2, 1.65), 14.5, 9.6, strength=1.22)

    # Her positioned on the rule-of-thirds left, gazing warmly back/sideways with sunset glow
    build_girl_subject(
        name="Girl_SunsetCoast",
        location=(-0.58, 0.10, 0.0),
        yaw_deg=-34.0,
        head_turn_deg=26.0,
        head_pitch_deg=-3.0,
        head_tilt_deg=3.0,
        left_arm_deg=(-14.0, 12.0),
        right_arm_deg=(10.0, -11.0),
        stride=0.35,
    )

    add_area_light(scene, "Sun_BackRim", (1.8, 2.8, 2.2), (-0.4, 0.1, 1.15), energy=220.0, kelvin=3150.0, size=2.4, size_y=1.8)
    add_area_light(scene, "Key_Warm", (-2.2, -1.8, 2.1), (-0.5, 0.1, 1.10), energy=115.0, kelvin=4300.0, size=2.6, size_y=2.2)
    add_area_light(scene, "Fill_Sky", (2.4, -2.2, 1.8), (-0.4, 0.1, 1.05), energy=48.0, kelvin=6200.0, size=3.2, size_y=2.4)

    setup_world_and_camera(
        scene,
        world_hex="#F3DCC7",
        world_strength=0.40,
        cam_loc=(0.15, -2.85, 1.15),
        cam_target=(-0.18, 0.15, 1.08),
        lens=48.0,
        fstop=2.4,
        exposure=0.05,
    )
    configure_plate_cycles(scene, 1350, 900, samples=112)
    scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)


def render_plate_03_mountain_morning(cc0_dir: Path, out_path: Path) -> None:
    """
    LANDSCAPE 3:2 (1350x900) — Goes in Art_Left1_Mountain (left wall foreground).
    Bright airy morning balcony overlook with pale oak railing & mountain horizon.
    """
    clear_scene()
    scene = bpy.context.scene

    mat_wood = make_matte_material("BalconyOak", "#C9B99F", roughness=0.64, specular=0.22, bump_scale=22.0, bump_strength=0.025)
    add_box("DeckFloor", (0.0, 0.0, -0.05), (9.0, 4.5, 0.10), mat_wood)
    add_box("TopRail", (0.0, 0.90, 0.86), (9.0, 0.10, 0.06), mat_wood, bevel_width=0.008)
    add_box("MidRail", (0.0, 0.90, 0.44), (9.0, 0.06, 0.04), mat_wood, bevel_width=0.005)
    for px in (-2.4, -1.2, 0.0, 1.2, 2.4):
        add_box(f"Post_{px}", (px, 0.90, 0.43), (0.07, 0.07, 0.86), mat_wood, bevel_width=0.006)

    add_backdrop_plane("Backdrop_Mountain", cc0_dir / "plate_02_mountain.jpg", (0.0, 6.2, 1.55), 14.5, 9.6, strength=1.12)

    build_girl_subject(
        name="Girl_Mountain",
        location=(0.45, 0.12, 0.0),
        yaw_deg=26.0,
        head_turn_deg=-22.0,
        head_pitch_deg=-2.0,
        head_tilt_deg=-3.0,
        left_arm_deg=(8.0, 10.0),
        right_arm_deg=(-16.0, -10.0),
        stride=-0.25,
    )

    add_area_light(scene, "Key_Morning", (2.2, -1.7, 2.5), (0.4, 0.1, 1.15), energy=150.0, kelvin=5100.0, size=2.6, size_y=2.2)
    add_area_light(scene, "Rim_CoolWarm", (-2.0, 2.2, 2.1), (0.4, 0.1, 1.25), energy=110.0, kelvin=4600.0, size=2.2, size_y=1.8)
    add_area_light(scene, "Fill_Morning", (-2.3, -2.0, 1.6), (0.4, 0.1, 1.05), energy=52.0, kelvin=6400.0, size=3.0, size_y=2.2)

    setup_world_and_camera(
        scene,
        world_hex="#ECE7E2",
        world_strength=0.45,
        cam_loc=(-0.10, -2.75, 1.18),
        cam_target=(0.18, 0.15, 1.10),
        lens=50.0,
        fstop=2.4,
        exposure=0.02,
    )
    configure_plate_cycles(scene, 1350, 900, samples=112)
    scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)


def render_plate_04_seaside_walk(cc0_dir: Path, out_path: Path) -> None:
    """
    LANDSCAPE 3:2 (1350x900) — Goes in Art_Room2_Sea (visible through the doorway!).
    Sunlit golden beach boardwalk with Her strolling warmly in backlit sea glow.
    """
    clear_scene()
    scene = bpy.context.scene

    mat_board = make_matte_material("BoardwalkOak", "#D3C4AF", roughness=0.72, specular=0.18, bump_scale=24.0, bump_strength=0.03)
    add_box("Boardwalk", (0.0, 0.0, -0.05), (9.0, 5.0, 0.10), mat_board)
    add_backdrop_plane("Backdrop_GoldenSea", cc0_dir / "plate_03_sea.jpg", (0.0, 6.0, 1.65), 14.0, 9.3, strength=1.18)

    build_girl_subject(
        name="Girl_SeasideWalk",
        location=(0.12, 0.15, 0.0),
        yaw_deg=18.0,
        head_turn_deg=-15.0,
        head_pitch_deg=-2.0,
        head_tilt_deg=4.0,
        left_arm_deg=(12.0, 11.0),
        right_arm_deg=(-14.0, -11.0),
        stride=0.50,
    )

    add_area_light(scene, "Sun_GoldenBack", (-0.8, 3.0, 2.3), (0.1, 0.15, 1.15), energy=200.0, kelvin=3500.0, size=2.4, size_y=1.8)
    add_area_light(scene, "Key_Beach", (2.1, -1.9, 2.2), (0.1, 0.15, 1.15), energy=125.0, kelvin=4600.0, size=2.6, size_y=2.2)
    add_area_light(scene, "Fill_Soft", (-2.2, -1.8, 1.6), (0.1, 0.15, 1.05), energy=50.0, kelvin=5800.0, size=2.8, size_y=2.2)

    setup_world_and_camera(
        scene,
        world_hex="#F4E4CE",
        world_strength=0.45,
        cam_loc=(-0.05, -2.75, 1.16),
        cam_target=(0.06, 0.15, 1.08),
        lens=50.0,
        fstop=2.4,
        exposure=0.05,
    )
    configure_plate_cycles(scene, 1350, 900, samples=112)
    scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)


def render_all_girl_plates(out_dir: Path | None = None) -> dict[str, Path]:
    cc0_dir = THIS_DIR / "assets" / "cc0_plates"
    if out_dir is None:
        out_dir = THIS_DIR / "assets" / "girl_plates"
    out_dir.mkdir(parents=True, exist_ok=True)

    jobs = [
        ("focal_portrait", out_dir / "girl_01_portrait.png", render_plate_01_focal_portrait),
        ("sunset_terrace", out_dir / "girl_02_sunset_terrace.png", render_plate_02_sunset_terrace),
        ("mountain_morning", out_dir / "girl_03_mountain_morning.png", render_plate_03_mountain_morning),
        ("seaside_walk", out_dir / "girl_04_seaside_walk.png", render_plate_04_seaside_walk),
    ]
    outputs: dict[str, Path] = {}
    for label, path, fn in jobs:
        t0 = time.time()
        print(f"[build_girl_plates] Rendering {label} -> {path.name}...")
        fn(cc0_dir, path)
        print(f"[build_girl_plates] Done {path.name} in {time.time() - t0:.1f}s")
        outputs[label] = path
    return outputs


if __name__ == "__main__":
    render_all_girl_plates()
