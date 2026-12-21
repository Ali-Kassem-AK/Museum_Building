"""
Our Museum — Reproducible Blender 5.3 Gallery Scene Builder
Builds a quiet private architectural gallery room matching the Our Museum
design system tokens (paper #F7F4EE, surface-2 #EFEAE2, ink #1D1B19,
single oxblood #8E2F2F accent cushion).

No people, no text, no logos, no sparkles, no clip-art props.
All framed artworks use verified CC0 plates under tools/blender/assets/cc0_plates/.
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Tuple

import bmesh
import bpy
from mathutils import Vector


def srgb_to_linear_channel(c: float) -> float:
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_str: str, alpha: float = 1.0) -> Tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    r = srgb_to_linear_channel(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear_channel(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear_channel(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def kelvin_to_rgb_linear(kelvin: float) -> Tuple[float, float, float]:
    """Approximate blackbody color temperature in linear RGB."""
    temp = kelvin / 100.0
    if temp <= 66.0:
        r = 1.0
        g = max(0.0, min(1.0, (99.4708025861 * math.log(max(temp, 1.0)) - 161.1195681661) / 255.0))
        if temp <= 19.0:
            b = 0.0
        else:
            b = max(0.0, min(1.0, (138.5177312231 * math.log(temp - 10.0) - 305.0447927307) / 255.0))
    else:
        r = max(0.0, min(1.0, (329.698727446 * ((temp - 60.0) ** -0.1332047592)) / 255.0))
        g = max(0.0, min(1.0, (288.1221695283 * ((temp - 60.0) ** -0.0755148492)) / 255.0))
        b = 1.0
    return (
        srgb_to_linear_channel(r),
        srgb_to_linear_channel(g),
        srgb_to_linear_channel(b),
    )


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def add_box(
    name: str,
    location: Tuple[float, float, float],
    size: Tuple[float, float, float],
    material: bpy.types.Material | None = None,
    bevel_width: float = 0.0,
    bevel_segments: int = 2,
) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel_width > 0.0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel_width
        mod.segments = bevel_segments
        mod.limit_method = "ANGLE"
    if material is not None:
        if obj.data.materials:
            obj.data.materials[0] = material
        else:
            obj.data.materials.append(material)
    return obj


def add_monolithic_portal_wall(
    name: str,
    x_min: float,
    x_max: float,
    y_front: float,
    thickness: float,
    z_min: float,
    z_max: float,
    door_x_min: float,
    door_x_max: float,
    door_z_max: float,
    material: bpy.types.Material,
) -> bpy.types.Object:
    """
    Build a seamless, monolithic wall with an architectural doorway opening
    (zero interior coplanar seams between wall piers and header).
    """
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    y0 = y_front
    y1 = y_front + thickness

    # 8-vertex U-shaped profile extruded along Y (front face at y0, back face at y1)
    # Build via clean non-overlapping quads:
    # Left pier, Right pier, Header — merged by distance so front/back faces share vertices cleanly
    # Actually construct exact front & back U-polygon rings and bridge!
    profile_2d = [
        (x_min, z_min),
        (door_x_min, z_min),
        (door_x_min, door_z_max),
        (door_x_max, door_z_max),
        (door_x_max, z_min),
        (x_max, z_min),
        (x_max, z_max),
        (x_min, z_max),
    ]
    front_verts = [bm.verts.new((x, y0, z)) for (x, z) in profile_2d]
    back_verts = [bm.verts.new((x, y1, z)) for (x, z) in profile_2d]

    # Front face (facing -Y) — single seamless n-gon -> clean flat shading!
    bm.faces.new(front_verts)
    # Back face (facing +Y)
    bm.faces.new(list(reversed(back_verts)))

    # Side & doorway jamb / soffit faces connecting front & back loops
    n = len(profile_2d)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new([front_verts[j], front_verts[i], back_verts[i], back_verts[j]])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj.data.materials.append(material)
    return obj


def make_plaster_material(name: str = "Mat_Plaster", hex_color: str = "#F7F4EE") -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    # Fine lime-plaster micro-texture (completely matte)
    noise_fine = nt.nodes.new("ShaderNodeTexNoise")
    noise_fine.inputs["Scale"].default_value = 42.0
    noise_fine.inputs["Detail"].default_value = 8.0
    noise_fine.inputs["Roughness"].default_value = 0.65

    noise_broad = nt.nodes.new("ShaderNodeTexNoise")
    noise_broad.inputs["Scale"].default_value = 1.8
    noise_broad.inputs["Detail"].default_value = 4.0
    noise_broad.inputs["Roughness"].default_value = 0.55

    mix_col = nt.nodes.new("ShaderNodeMix")
    mix_col.data_type = "RGBA"
    base_rgba = hex_to_linear_rgba(hex_color)
    warm_shift = (base_rgba[0] * 0.94, base_rgba[1] * 0.935, base_rgba[2] * 0.925, 1.0)
    mix_col.inputs["A"].default_value = base_rgba
    mix_col.inputs["B"].default_value = warm_shift

    map_broad = nt.nodes.new("ShaderNodeMapRange")
    map_broad.inputs["From Min"].default_value = 0.30
    map_broad.inputs["From Max"].default_value = 0.70
    map_broad.inputs["To Min"].default_value = 0.0
    map_broad.inputs["To Max"].default_value = 0.45

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.04
    bump.inputs["Distance"].default_value = 0.002

    bsdf.inputs["Roughness"].default_value = 0.92
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.18

    nt.links.new(tex_coord.outputs["Object"], noise_fine.inputs["Vector"])
    nt.links.new(tex_coord.outputs["Object"], noise_broad.inputs["Vector"])
    nt.links.new(noise_broad.outputs["Fac"], map_broad.inputs["Value"])
    nt.links.new(map_broad.outputs["Result"], mix_col.inputs["Factor"])
    nt.links.new(mix_col.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(noise_fine.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_pale_oak_floor_material(name: str = "Mat_PaleOakFloor") -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    # Wide European pale oak planks running along Y
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.42
    brick.inputs["Scale"].default_value = 1.0
    brick.inputs["Brick Width"].default_value = 0.22
    brick.inputs["Row Height"].default_value = 2.6
    brick.inputs["Mortar Size"].default_value = 0.0035
    brick.inputs["Mortar Smooth"].default_value = 0.18
    brick.inputs["Bias"].default_value = 0.0
    # Distinct warm pale oak grounded slightly darker than wall plaster (#F7F4EE)
    brick.inputs["Color1"].default_value = hex_to_linear_rgba("#D8CEBD")
    brick.inputs["Color2"].default_value = hex_to_linear_rgba("#C9BFA9")
    brick.inputs["Mortar"].default_value = hex_to_linear_rgba("#7C7263")

    # Elongated wood grain along Y
    mapping_grain = nt.nodes.new("ShaderNodeMapping")
    mapping_grain.inputs["Scale"].default_value = (18.0, 1.3, 4.0)

    noise_grain = nt.nodes.new("ShaderNodeTexNoise")
    noise_grain.inputs["Scale"].default_value = 4.2
    noise_grain.inputs["Detail"].default_value = 10.0
    noise_grain.inputs["Roughness"].default_value = 0.64
    noise_grain.inputs["Distortion"].default_value = 0.45

    mix_grain = nt.nodes.new("ShaderNodeMix")
    mix_grain.data_type = "RGBA"
    mix_grain.blend_type = "MULTIPLY"
    mix_grain.inputs["Factor"].default_value = 0.22

    ramp_grain = nt.nodes.new("ShaderNodeValToRGB")
    ramp_grain.color_ramp.elements[0].position = 0.22
    ramp_grain.color_ramp.elements[0].color = (0.72, 0.67, 0.61, 1.0)
    ramp_grain.color_ramp.elements[1].position = 0.78
    ramp_grain.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)

    # Matte oil-rubbed satin-matte finish (0.48..0.68 — soft natural sheen, never plastic)
    map_rough = nt.nodes.new("ShaderNodeMapRange")
    map_rough.inputs["From Min"].default_value = 0.2
    map_rough.inputs["From Max"].default_value = 0.8
    map_rough.inputs["To Min"].default_value = 0.48
    map_rough.inputs["To Max"].default_value = 0.68

    math_bump = nt.nodes.new("ShaderNodeMath")
    math_bump.operation = "MULTIPLY_ADD"
    math_bump.inputs[1].default_value = -0.9

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.10
    bump.inputs["Distance"].default_value = 0.003

    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.34

    nt.links.new(tex_coord.outputs["Object"], brick.inputs["Vector"])
    nt.links.new(tex_coord.outputs["Object"], mapping_grain.inputs["Vector"])
    nt.links.new(mapping_grain.outputs["Vector"], noise_grain.inputs["Vector"])
    nt.links.new(noise_grain.outputs["Fac"], ramp_grain.inputs["Fac"])
    nt.links.new(brick.outputs["Color"], mix_grain.inputs["A"])
    nt.links.new(ramp_grain.outputs["Color"], mix_grain.inputs["B"])
    nt.links.new(mix_grain.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(noise_grain.outputs["Fac"], map_rough.inputs["Value"])
    nt.links.new(map_rough.outputs["Result"], bsdf.inputs["Roughness"])
    nt.links.new(brick.outputs["Fac"], math_bump.inputs[0])
    nt.links.new(noise_grain.outputs["Fac"], math_bump.inputs[2])
    nt.links.new(math_bump.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_matte_material(
    name: str,
    hex_color: str,
    roughness: float = 0.75,
    specular: float = 0.25,
    bump_scale: float = 0.0,
    bump_strength: float = 0.0,
) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba(hex_color)
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = specular

    if bump_scale > 0.0 and bump_strength > 0.0:
        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = bump_scale
        noise.inputs["Detail"].default_value = 8.0
        noise.inputs["Roughness"].default_value = 0.7
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.002
        nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_oxblood_wool_material(name: str = "Mat_OxbloodCushion") -> bpy.types.Material:
    """Single oxblood (#8E2F2F) accent: deep matte woven wool bench cushion."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    wave_x = nt.nodes.new("ShaderNodeTexWave")
    wave_x.wave_type = "BANDS"
    wave_x.bands_direction = "X"
    wave_x.inputs["Scale"].default_value = 110.0
    wave_x.inputs["Distortion"].default_value = 1.0

    wave_y = nt.nodes.new("ShaderNodeTexWave")
    wave_y.wave_type = "BANDS"
    wave_y.bands_direction = "Y"
    wave_y.inputs["Scale"].default_value = 110.0
    wave_y.inputs["Distortion"].default_value = 1.0

    mix_weave = nt.nodes.new("ShaderNodeMath")
    mix_weave.operation = "MULTIPLY"

    # Calibrated albedo so under direct sun + AgX it reads true rich oxblood #8E2F2F (not pastel pink)
    base_col = hex_to_linear_rgba("#6E1D1D")
    deep_col = hex_to_linear_rgba("#4E1313")
    mix_col = nt.nodes.new("ShaderNodeMix")
    mix_col.data_type = "RGBA"
    mix_col.inputs["A"].default_value = deep_col
    mix_col.inputs["B"].default_value = base_col

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.11
    bump.inputs["Distance"].default_value = 0.0015

    bsdf.inputs["Roughness"].default_value = 0.94
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.08
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.05
    if "Sheen Tint" in bsdf.inputs:
        if hasattr(bsdf.inputs["Sheen Tint"], "default_value"):
            try:
                bsdf.inputs["Sheen Tint"].default_value = hex_to_linear_rgba("#772525")
            except TypeError:
                bsdf.inputs["Sheen Tint"].default_value = 0.5

    nt.links.new(tex_coord.outputs["Object"], wave_x.inputs["Vector"])
    nt.links.new(tex_coord.outputs["Object"], wave_y.inputs["Vector"])
    nt.links.new(wave_x.outputs["Fac"], mix_weave.inputs[0])
    nt.links.new(wave_y.outputs["Fac"], mix_weave.inputs[1])
    nt.links.new(mix_weave.outputs["Value"], mix_col.inputs["Factor"])
    nt.links.new(mix_col.outputs["Result"], bsdf.inputs["Base Color"])
    nt.links.new(mix_weave.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_artwork_material(name: str, image_path: Path) -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex_img = nt.nodes.new("ShaderNodeTexImage")

    img = bpy.data.images.load(str(image_path.resolve()), check_existing=True)
    img.colorspace_settings.name = "sRGB"
    tex_img.image = img
    tex_img.extension = "EXTEND"

    bsdf.inputs["Roughness"].default_value = 0.72
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.22

    nt.links.new(tex_img.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def add_framed_artwork(
    name: str,
    image_path: Path,
    wall: str,
    pos_along_wall: float,
    center_z: float,
    img_width: float,
    img_height: float,
    mat_frame: bpy.types.Material,
    mat_mount: bpy.types.Material,
    mat_placard: bpy.types.Material,
    wall_coord: float,
    mat_margin: float = 0.11,
    frame_face: float = 0.026,
    frame_depth: float = 0.044,
    placard_side: float = 1.0,
) -> None:
    art_mat = make_artwork_material(f"Mat_{name}", image_path)

    mount_w = img_width + 2.0 * mat_margin
    mount_h = img_height + 2.0 * mat_margin
    outer_w = mount_w + 2.0 * frame_face
    outer_h = mount_h + 2.0 * frame_face

    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)

    def make_child_box(cname: str, loc: Tuple[float, float, float], size: Tuple[float, float, float], mat: bpy.types.Material, bevel: float = 0.0015) -> bpy.types.Object:
        obj = add_box(cname, loc, size, mat, bevel_width=bevel, bevel_segments=2)
        obj.parent = root
        return obj

    make_child_box(f"{name}_Mount", (0.0, -0.015, 0.0), (mount_w, 0.012, mount_h), mat_mount, bevel=0.0005)
    make_child_box(f"{name}_FrameTop", (0.0, -frame_depth * 0.5, mount_h * 0.5 + frame_face * 0.5), (outer_w, frame_depth, frame_face), mat_frame)
    make_child_box(f"{name}_FrameBot", (0.0, -frame_depth * 0.5, -(mount_h * 0.5 + frame_face * 0.5)), (outer_w, frame_depth, frame_face), mat_frame)
    make_child_box(f"{name}_FrameLeft", (-(mount_w * 0.5 + frame_face * 0.5), -frame_depth * 0.5, 0.0), (frame_face, frame_depth, mount_h), mat_frame)
    make_child_box(f"{name}_FrameRight", (mount_w * 0.5 + frame_face * 0.5, -frame_depth * 0.5, 0.0), (frame_face, frame_depth, mount_h), mat_frame)

    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0.0, -0.022, 0.0))
    plane = bpy.context.active_object
    plane.name = f"{name}_Print"
    plane.rotation_euler = (math.radians(90.0), 0.0, 0.0)
    plane.scale = (img_width, img_height, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    plane.data.materials.append(art_mat)
    plane.parent = root

    if placard_side != 0.0:
        px = placard_side * (outer_w * 0.5 + 0.16)
        pz = -(outer_h * 0.5) + 0.15
        make_child_box(f"{name}_Placard", (px, -0.003, pz), (0.11, 0.005, 0.075), mat_placard, bevel=0.0005)

    if wall == "back":
        root.location = (pos_along_wall, wall_coord, center_z)
        root.rotation_euler = (0.0, 0.0, 0.0)
    elif wall == "left":
        # Left wall sits at X = wall_coord, artwork faces +X (rotate -Y by +90 deg around Z -> +X)
        root.location = (wall_coord, pos_along_wall, center_z)
        root.rotation_euler = (0.0, 0.0, math.radians(90.0))
    elif wall == "right":
        # Right wall sits at X = wall_coord, artwork faces -X (rotate -Y by -90 deg around Z -> -X)
        root.location = (wall_coord, pos_along_wall, center_z)
        root.rotation_euler = (0.0, 0.0, math.radians(-90.0))


def aim_sun_from_direction(sun_obj: bpy.types.Object, light_travel_vec: Tuple[float, float, float]) -> None:
    """Point a Blender SUN light along exact world vector light_travel_vec."""
    v = Vector(light_travel_vec).normalized()
    sun_obj.rotation_euler = v.to_track_quat("-Z", "Y").to_euler()


THEME_LOOKS: dict[str, dict[str, object]] = {
    "cherry-blossom-garden": {
        "wall": "#F9EDF0",
        "wall2": "#F2E2E6",
        "ceiling": "#FFF9FA",
        "floor": "#DFCBB5",
        "frame": "#8E6F5E",
        "cushion": "#A64D64",
        "preset": "morning",
        "sun_kelvin": 5100.0,
        "sky_kelvin": 5600.0,
        "exposure": 0.04,
    },
    "grand-gallery": {
        "wall": "#F7F1E5",
        "wall2": "#EEE4D2",
        "ceiling": "#FBF7EE",
        "floor": "#C7AE8D",
        "frame": "#9E7A38",
        "cushion": "#7A2D28",
        "preset": "late-afternoon",
        "sun_kelvin": 4200.0,
        "sky_kelvin": 4700.0,
        "exposure": 0.0,
    },
    "white-cube": {
        "wall": "#F8F9FA",
        "wall2": "#EFF1F4",
        "ceiling": "#FFFFFF",
        "floor": "#D8D6D1",
        "frame": "#1D1B19",
        "cushion": "#3A4E66",
        "preset": "morning",
        "sun_kelvin": 5700.0,
        "sky_kelvin": 6200.0,
        "exposure": 0.05,
    },
    "starry-night": {
        "wall": "#3D426B",
        "wall2": "#2F3459",
        "ceiling": "#2B2F52",
        "floor": "#54556B",
        "frame": "#B48E44",
        "cushion": "#333863",
        "preset": "dusk",
        "sun_kelvin": 3100.0,
        "sky_kelvin": 6800.0,
        "exposure": 0.35,
    },
    "cozy-cottage": {
        "wall": "#F8EFE4",
        "wall2": "#F0E2D1",
        "ceiling": "#FDF8F1",
        "floor": "#CEA982",
        "frame": "#6E4B35",
        "cushion": "#9F5434",
        "preset": "late-afternoon",
        "sun_kelvin": 3950.0,
        "sky_kelvin": 4500.0,
        "exposure": 0.02,
    },
}


def build_gallery_scene(
    preset: str = "late-afternoon",
    assets_dir: Path | None = None,
    theme_id: str | None = None,
) -> bpy.types.Scene:
    clear_scene()
    scene = bpy.context.scene

    if assets_dir is None:
        assets_dir = Path(__file__).resolve().parent / "assets" / "cc0_plates"

    theme_cfg = THEME_LOOKS.get(theme_id) if theme_id else None
    if theme_cfg is not None:
        preset = str(theme_cfg["preset"])

    # Palette from Section 4.2 tokens (or matching theme pack when rendering Look previews)
    wall_hex = str(theme_cfg["wall"]) if theme_cfg else "#F7F4EE"
    wall2_hex = str(theme_cfg["wall2"]) if theme_cfg else "#F1ECE2"
    ceil_hex = str(theme_cfg["ceiling"]) if theme_cfg else "#FAF8F4"
    frame_hex = str(theme_cfg["frame"]) if theme_cfg else "#1D1B19"

    mat_plaster = make_plaster_material("Mat_WallPlaster", wall_hex)
    mat_plaster_room2 = make_plaster_material("Mat_WallPlasterRoom2", wall2_hex)
    mat_ceiling = make_plaster_material("Mat_CeilingPlaster", ceil_hex)
    if theme_cfg:
        mat_floor = make_matte_material(
            "Mat_ThemeFloor",
            str(theme_cfg["floor"]),
            roughness=0.66 if theme_id == "white-cube" else 0.56,
            specular=0.22,
            bump_scale=24.0,
            bump_strength=0.03,
        )
    else:
        mat_floor = make_pale_oak_floor_material("Mat_PaleOakFloor")
    mat_shadow_gap = make_matte_material("Mat_ShadowGap", "#2D2A27", roughness=0.92, specular=0.05)
    mat_frame = make_matte_material(
        "Mat_FrameInk",
        frame_hex,
        roughness=0.42 if theme_id in ("grand-gallery", "starry-night") else 0.58,
        specular=0.35 if theme_id in ("grand-gallery", "starry-night") else 0.22,
        bump_scale=28.0,
        bump_strength=0.025,
    )
    mat_mount = make_matte_material("Mat_ArchivalMount", "#FAF8F4", roughness=0.90, specular=0.14)
    mat_placard = make_matte_material("Mat_WallPlacard", "#FFFFFF", roughness=0.88, specular=0.14)
    mat_bench_oak = make_matte_material("Mat_BenchOak", "#C8BCA6", roughness=0.62, specular=0.28, bump_scale=18.0, bump_strength=0.03)
    if theme_cfg:
        mat_cushion = make_matte_material(
            "Mat_ThemeCushion",
            str(theme_cfg["cushion"]),
            roughness=0.88,
            specular=0.08,
            bump_scale=42.0,
            bump_strength=0.035,
        )
    else:
        mat_cushion = make_oxblood_wool_material("Mat_OxbloodCushion")
    mat_mullion = make_matte_material("Mat_WindowMullion", "#383430", roughness=0.65, specular=0.2)

    # ---- Architectural Shell ----
    # Intimate European gallery proportions:
    # Room 1: X in [-3.4, +3.6] (7.0m wide), Y in [-4.8, +6.6] (11.4m deep), Z in [0.0, 3.85]
    # Room 2: Y in [7.05, 11.8]
    wall_h = 3.85
    gap_h = 0.026

    # Continuous pale oak floor
    add_box("Floor_Main", (0.1, 3.8, -0.05), (9.6, 18.2, 0.10), mat_floor)

    # Left gallery wall (X = -3.4)
    add_box("Wall_Left", (-3.55, 1.0, gap_h + (wall_h - gap_h) * 0.5), (0.30, 12.2, wall_h - gap_h), mat_plaster)
    add_box("Wall_Left_ShadowGap", (-3.58, 1.0, gap_h * 0.5), (0.30, 12.2, gap_h), mat_shadow_gap)

    # Behind-camera wall (Y = -4.8)
    add_box("Wall_Rear", (0.1, -4.95, wall_h * 0.5), (8.2, 0.30, wall_h), mat_plaster)

    # Right wall (X = +3.6) with TWO tall architectural window openings letting real sunlight stream across floor & left wall!
    # Window 1: Y in [-0.4, 1.7], Z in [0.45, 3.45]
    # Window 2: Y in [2.6, 4.7], Z in [0.45, 3.45]
    rw_x = 3.82
    rw_thick = 0.44
    add_box("Wall_Right_PierA", (rw_x, -2.60, wall_h * 0.5), (rw_thick, 4.40, wall_h), mat_plaster)
    add_box("Wall_Right_PierB", (rw_x, 2.15, wall_h * 0.5), (rw_thick, 0.90, wall_h), mat_plaster)
    add_box("Wall_Right_PierC", (rw_x, 5.75, wall_h * 0.5), (rw_thick, 2.10, wall_h), mat_plaster)
    add_box("Wall_Right_Sill1", (rw_x, 0.65, 0.225), (rw_thick, 2.10, 0.45), mat_plaster)
    add_box("Wall_Right_Sill2", (rw_x, 3.65, 0.225), (rw_thick, 2.10, 0.45), mat_plaster)
    add_box("Wall_Right_Lintel1", (rw_x, 0.65, 3.65), (rw_thick, 2.10, 0.40), mat_plaster)
    add_box("Wall_Right_Lintel2", (rw_x, 3.65, 3.65), (rw_thick, 2.10, 0.40), mat_plaster)
    add_box("Window1_Mullion", (3.94, 0.65, 1.95), (0.04, 0.04, 3.00), mat_mullion)
    add_box("Window2_Mullion", (3.94, 3.65, 1.95), (0.04, 0.04, 3.00), mat_mullion)

    # Monolithic seamless back wall (Y = 6.60..7.05) with architectural portal X in [-2.05, -0.10], Z up to 2.95
    add_monolithic_portal_wall(
        name="Wall_Back_Monolithic",
        x_min=-3.40,
        x_max=3.60,
        y_front=6.60,
        thickness=0.45,
        z_min=gap_h,
        z_max=wall_h,
        door_x_min=-2.05,
        door_x_max=-0.10,
        door_z_max=2.95,
        material=mat_plaster,
    )
    add_box("Wall_Back_Left_Gap", (-2.725, 6.84, gap_h * 0.5), (1.35, 0.45, gap_h), mat_shadow_gap)
    add_box("Wall_Back_Right_Gap", (1.75, 6.84, gap_h * 0.5), (3.70, 0.45, gap_h), mat_shadow_gap)

    # Room 2 walls (beyond portal)
    add_box("Room2_Wall_Far", (-0.5, 11.45, gap_h + (wall_h - gap_h) * 0.5), (8.6, 0.30, wall_h - gap_h), mat_plaster_room2)
    add_box("Room2_Wall_Far_Gap", (-0.5, 11.48, gap_h * 0.5), (8.6, 0.30, gap_h), mat_shadow_gap)
    add_box("Room2_Wall_Left", (-4.45, 9.2, wall_h * 0.5), (0.30, 5.2, wall_h), mat_plaster_room2)
    add_box("Room2_Wall_Right", (3.65, 9.2, wall_h * 0.5), (0.30, 5.2, wall_h), mat_plaster_room2)
    add_box("Room2_Ceiling", (-0.5, 9.2, wall_h + 0.12), (8.6, 5.4, 0.24), mat_ceiling)

    # Main Room Ceiling — single monolithic ceiling plane with clean skylight coffer aperture (zero seams)
    def add_monolithic_ceiling() -> None:
        mesh = bpy.data.meshes.new("Ceiling_Monolithic")
        obj = bpy.data.objects.new("Ceiling_Monolithic", mesh)
        bpy.context.collection.objects.link(obj)
        bm = bmesh.new()
        z0 = wall_h
        z1 = wall_h + 0.28
        # Outer rectangle: X[-3.7, 3.9], Y[-5.0, 7.1]
        # Inner skylight opening: X[-1.15, 1.25], Y[-0.4, 4.7]
        ox0, ox1, oy0, oy1 = -3.70, 3.90, -5.00, 7.10
        ix0, ix1, iy0, iy1 = -1.15, 1.25, -0.40, 4.70
        # Build 4 seamless flat quads with exact shared vertices on z0 & z1, plus smooth/flat normals
        pts_o = [(ox0, oy0), (ox1, oy0), (ox1, oy1), (ox0, oy1)]
        pts_i = [(ix0, iy0), (ix1, iy0), (ix1, iy1), (ix0, iy1)]
        bo = [bm.verts.new((x, y, z0)) for (x, y) in pts_o]
        bi = [bm.verts.new((x, y, z0)) for (x, y) in pts_i]
        to = [bm.verts.new((x, y, z1)) for (x, y) in pts_o]
        ti = [bm.verts.new((x, y, z1)) for (x, y) in pts_i]
        for k in range(4):
            kn = (k + 1) % 4
            # Bottom visible ceiling ring (normal -Z)
            bm.faces.new([bo[k], bi[k], bi[kn], bo[kn]])
            # Top ceiling ring (normal +Z)
            bm.faces.new([to[k], to[kn], ti[kn], ti[k]])
            # Inner skylight aperture vertical faces
            bm.faces.new([bi[k], ti[k], ti[kn], bi[kn]])
            # Outer perimeter
            bm.faces.new([bo[k], bo[kn], to[kn], to[k]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        obj.data.materials.append(mat_ceiling)

    add_monolithic_ceiling()
    # Coffer vertical walls & gentle louver baffles above the monolithic ceiling
    add_box("Coffer_Wall_L", (-1.21, 2.15, wall_h + 0.56), (0.12, 5.30, 0.62), mat_ceiling)
    add_box("Coffer_Wall_R", (1.31, 2.15, wall_h + 0.56), (0.12, 5.30, 0.62), mat_ceiling)
    add_box("Coffer_Wall_F", (0.05, -0.46, wall_h + 0.56), (2.64, 0.12, 0.62), mat_ceiling)
    add_box("Coffer_Wall_B", (0.05, 4.76, wall_h + 0.56), (2.64, 0.12, 0.62), mat_ceiling)
    for y_blade in (0.9, 2.2, 3.5):
        add_box(f"Coffer_Baffle_{y_blade}", (0.05, y_blade, wall_h + 0.44), (2.40, 0.05, 0.28), mat_ceiling)

    # ---- Low Architectural Gallery Bench (Single Oxblood Accent Cushion) ----
    # Oriented gracefully parallel to the back wall, completely in frame with legs & floor shadow visible
    bench_x = 0.85
    bench_y = 3.20
    bench_len = 1.72  # along X
    bench_w = 0.56    # along Y
    add_box("Bench_SeatFrame", (bench_x, bench_y, 0.34), (bench_len, bench_w, 0.06), mat_bench_oak, bevel_width=0.004)
    add_box("Bench_Leg_Left", (bench_x - 0.64, bench_y, 0.155), (0.055, bench_w - 0.08, 0.31), mat_bench_oak, bevel_width=0.003)
    add_box("Bench_Leg_Right", (bench_x + 0.64, bench_y, 0.155), (0.055, bench_w - 0.08, 0.31), mat_bench_oak, bevel_width=0.003)
    add_box("Bench_Stretcher", (bench_x, bench_y, 0.22), (1.24, 0.05, 0.05), mat_bench_oak, bevel_width=0.002)
    add_box(
        "Bench_OxbloodCushion",
        (bench_x, bench_y, 0.405),
        (bench_len - 0.02, bench_w - 0.02, 0.070),
        mat_cushion,
        bevel_width=0.022,
        bevel_segments=5,
    )

    # ---- Framed CC0 Photographs ----
    # 1. Back Wall Hero (Room 1 right of doorway): plate_01_coast (3:2 landscape)
    add_framed_artwork(
        name="Art_BackHero_Coast",
        image_path=assets_dir / "plate_01_coast.jpg",
        wall="back",
        pos_along_wall=1.55,
        center_z=1.58,
        img_width=1.29,
        img_height=0.86,
        mat_frame=mat_frame,
        mat_mount=mat_mount,
        mat_placard=mat_placard,
        wall_coord=6.60,
        mat_margin=0.11,
        placard_side=1.0,
    )

    # 2. Left Wall Midground (sweeping into gallery perspective): plate_02_mountain (3:2)
    add_framed_artwork(
        name="Art_Left1_Mountain",
        image_path=assets_dir / "plate_02_mountain.jpg",
        wall="left",
        pos_along_wall=2.25,
        center_z=1.58,
        img_width=1.32,
        img_height=0.88,
        mat_frame=mat_frame,
        mat_mount=mat_mount,
        mat_placard=mat_placard,
        wall_coord=-3.40,
        mat_margin=0.11,
        placard_side=1.0,
    )

    # 3. Left Wall Deeper: plate_05_floral_vase (portrait oil painting)
    add_framed_artwork(
        name="Art_Left2_StillLife",
        image_path=assets_dir / "plate_05_floral_vase.jpg",
        wall="left",
        pos_along_wall=4.95,
        center_z=1.58,
        img_width=0.72,
        img_height=1.02,
        mat_frame=mat_frame,
        mat_mount=mat_mount,
        mat_placard=mat_placard,
        wall_coord=-3.40,
        mat_margin=0.10,
        placard_side=1.0,
    )

    # 4. Room 2 Far Wall (perfectly centered through the portal!): plate_03_sea (3:2)
    add_framed_artwork(
        name="Art_Room2_Sea",
        image_path=assets_dir / "plate_03_sea.jpg",
        wall="back",
        pos_along_wall=-1.30,
        center_z=1.56,
        img_width=1.20,
        img_height=0.80,
        mat_frame=mat_frame,
        mat_mount=mat_mount,
        mat_placard=mat_placard,
        wall_coord=11.30,
        mat_margin=0.10,
        placard_side=1.0,
    )

    # ---- Lighting & Camera Presets (differing only in time of day & gentle composition shift) ----
    # Note: light_travel_vec points FROM right windows (+X) INTO room (-X), slightly forward (+Y) and downward (-Z)
    presets = {
        "morning": {
            "cam_loc": (0.76, -3.15, 1.58),
            "cam_yaw_deg": 6.8,
            "cam_lens": 36.0,
            "sun_kelvin": 5500.0,
            "sun_energy": 11.5,
            "sun_dir": (-0.80, 0.14, -0.58),  # crisp higher morning sun (~35 deg elev)
            "sun_angle_deg": 2.2,
            "sky_kelvin": 5800.0,
            "sky_energy": 120.0,
            "room2_energy": 115.0,
            "window_fill_energy": 90.0,
            "world_strength": 0.11,
            "exposure": -0.05,
            "wash_energy": 12.0,
            "wash_kelvin": 5100.0,
        },
        "late-afternoon": {
            "cam_loc": (0.62, -3.10, 1.58),
            "cam_yaw_deg": 5.8,
            "cam_lens": 37.0,
            "sun_kelvin": 4450.0,
            "sun_energy": 15.5,
            "sun_dir": (-0.91, 0.22, -0.34),  # warm low late-afternoon sun (~20 deg elev), long soft shadows
            "sun_angle_deg": 3.5,
            "sky_kelvin": 4950.0,
            "sky_energy": 85.0,
            "room2_energy": 105.0,
            "window_fill_energy": 58.0,
            "world_strength": 0.07,
            "exposure": -0.02,
            "wash_energy": 16.0,
            "wash_kelvin": 4300.0,
        },
        "dusk": {
            "cam_loc": (0.48, -3.00, 1.56),
            "cam_yaw_deg": 4.6,
            "cam_lens": 39.0,
            "sun_kelvin": 3500.0,
            "sun_energy": 11.0,
            "sun_dir": (-0.95, 0.25, -0.17),  # very low golden dusk sun (~10 deg elev)
            "sun_angle_deg": 4.8,
            "sky_kelvin": 6200.0,
            "sky_energy": 42.0,
            "room2_energy": 82.0,
            "window_fill_energy": 28.0,
            "world_strength": 0.04,
            "exposure": 0.10,
            "wash_energy": 72.0,
            "wash_kelvin": 3350.0,
        },
    }
    cfg = dict(presets[preset])
    if theme_cfg:
        cfg["sun_kelvin"] = float(theme_cfg["sun_kelvin"])
        cfg["sky_kelvin"] = float(theme_cfg["sky_kelvin"])
        cfg["exposure"] = float(theme_cfg["exposure"])
        if theme_id == "starry-night":
            cfg["sun_energy"] = 2.0
            cfg["sky_energy"] = 28.0
            cfg["wash_energy"] = 130.0
            cfg["wash_kelvin"] = 3200.0

    # World ambient sky
    world = bpy.data.worlds.new("World_Gallery")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        sky_rgb = kelvin_to_rgb_linear(cfg["sky_kelvin"])
        bg.inputs["Color"].default_value = (sky_rgb[0], sky_rgb[1], sky_rgb[2], 1.0)
        bg.inputs["Strength"].default_value = cfg["world_strength"]

    # 1. Directional Sun aimed precisely through the two tall right-wall windows
    sun_data = bpy.data.lights.new("Light_Sun", type="SUN")
    sun_data.energy = cfg["sun_energy"]
    sun_data.color = kelvin_to_rgb_linear(cfg["sun_kelvin"])
    sun_data.angle = math.radians(cfg["sun_angle_deg"])
    sun_obj = bpy.data.objects.new("Light_Sun", sun_data)
    bpy.context.collection.objects.link(sun_obj)
    aim_sun_from_direction(sun_obj, cfg["sun_dir"])

    # 2. Soft overhead skylight inside recessed coffer
    sky_data = bpy.data.lights.new("Light_Skylight", type="AREA")
    sky_data.shape = "RECTANGLE"
    sky_data.size = 2.2
    sky_data.size_y = 4.5
    sky_data.energy = cfg["sky_energy"]
    sky_data.color = kelvin_to_rgb_linear(cfg["sky_kelvin"])
    if hasattr(sky_data, "spread"):
        sky_data.spread = math.radians(110.0)
    sky_obj = bpy.data.objects.new("Light_Skylight", sky_data)
    sky_obj.location = (0.03, 2.20, wall_h + 0.56)
    bpy.context.collection.objects.link(sky_obj)

    # 3. Gentle window sky-bounce portals
    for idx, wy in enumerate((0.65, 3.65), start=1):
        wf = bpy.data.lights.new(f"Light_WindowFill_{idx}", type="AREA")
        wf.shape = "RECTANGLE"
        wf.size = 1.90
        wf.size_y = 2.85
        wf.energy = cfg["window_fill_energy"]
        wf.color = kelvin_to_rgb_linear(cfg["sky_kelvin"])
        if hasattr(wf, "spread"):
            wf.spread = math.radians(95.0)
        wf_obj = bpy.data.objects.new(f"Light_WindowFill_{idx}", wf)
        wf_obj.location = (4.15, wy, 1.95)
        wf_obj.rotation_euler = (0.0, math.radians(90.0), 0.0)
        bpy.context.collection.objects.link(wf_obj)

    # 4. Room 2 skylight (gently illuminates far room so doorway reads with warm depth)
    r2_data = bpy.data.lights.new("Light_Room2Skylight", type="AREA")
    r2_data.shape = "RECTANGLE"
    r2_data.size = 2.4
    r2_data.size_y = 2.4
    r2_data.energy = cfg["room2_energy"]
    r2_data.color = kelvin_to_rgb_linear(cfg["sun_kelvin"] + 200.0)
    if hasattr(r2_data, "spread"):
        r2_data.spread = math.radians(95.0)
    r2_obj = bpy.data.objects.new("Light_Room2Skylight", r2_data)
    r2_obj.location = (-1.15, 9.6, wall_h - 0.08)
    bpy.context.collection.objects.link(r2_obj)

    # 5. Subtle museum ceiling grazers (subtle in daytime, richer warm gallery lamps at dusk)
    wash_targets = [
        ("Wash_BackHero", (1.55, 5.20, wall_h - 0.12), (math.radians(28.0), 0.0, 0.0), cfg["wash_energy"]),
        ("Wash_Left1", (-2.15, 1.55, wall_h - 0.12), (0.0, math.radians(-28.0), 0.0), cfg["wash_energy"] * 0.8),
        ("Wash_Left2", (-2.15, 4.45, wall_h - 0.12), (0.0, math.radians(-28.0), 0.0), cfg["wash_energy"] * 0.7),
    ]
    for wname, wloc, wrot, weng in wash_targets:
        wl = bpy.data.lights.new(wname, type="AREA")
        wl.shape = "RECTANGLE"
        wl.size = 0.75
        wl.size_y = 0.30
        wl.energy = weng
        wl.color = kelvin_to_rgb_linear(cfg["wash_kelvin"])
        if hasattr(wl, "spread"):
            wl.spread = math.radians(58.0)
        wobj = bpy.data.objects.new(wname, wl)
        wobj.location = wloc
        wobj.rotation_euler = wrot
        bpy.context.collection.objects.link(wobj)

    # ---- Camera (36-40mm, eye height ~1.58m, strictly level horizon, zero roll) ----
    cam_data = bpy.data.cameras.new("Camera_Gallery")
    cam_data.lens = cfg["cam_lens"]
    cam_data.sensor_width = 36.0
    cam_data.clip_start = 0.1
    cam_data.clip_end = 50.0
    cam_obj = bpy.data.objects.new("Camera_Gallery", cam_data)
    cam_obj.location = cfg["cam_loc"]
    cam_obj.rotation_euler = (math.radians(90.0), 0.0, math.radians(cfg["cam_yaw_deg"]))
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    # ---- Color Management (AgX Medium/Base Contrast) ----
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Base Contrast"
    scene.view_settings.exposure = cfg["exposure"]
    scene.view_settings.gamma = 1.0

    return scene
