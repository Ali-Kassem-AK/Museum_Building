"""
Renders a 6x5 labeled verification swatch sheet of all 30 B4 materials
to `docs/phase9/cards/material-library-swatches.png` via Blender 5.3 Cycles.
"""

from __future__ import annotations

import math
import os
import sys
import time
from pathlib import Path

import bmesh
import bpy

# Allow running directly from repo root via blender --background --python
REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT / "tools" / "blender") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))

from phase9_lib.materials import MATERIAL_SPECS, get_material, list_material_names

OUT_PATH = REPO_ROOT / "docs" / "phase9" / "cards" / "material-library-swatches.png"
RAW_PATH = REPO_ROOT / "docs" / "phase9" / "cards" / "_swatches_raw.png"

COLS = 6
ROWS = 5
SPACING_X = 1.65
SPACING_Y = 1.72
IMG_W = 1800
IMG_H = 1500


def configure_cycles(scene: bpy.types.Scene) -> str:
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 28
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.cycles.transmission_bounces = 2
    scene.cycles.transparent_max_bounces = 4

    device_used = "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.get_devices()
        for dev_type in ("OPTIX", "CUDA"):
            try:
                prefs.compute_device_type = dev_type
                devs = [d for d in prefs.devices if d.type == dev_type]
                if devs:
                    for d in prefs.devices:
                        d.use = d.type == dev_type
                    scene.cycles.device = "GPU"
                    device_used = f"GPU:{dev_type}:{devs[0].name}"
                    break
            except Exception:
                continue
    except Exception:
        scene.cycles.device = "CPU"

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.25
    scene.render.resolution_x = IMG_W
    scene.render.resolution_y = IMG_H
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    return device_used


def create_shader_ball_mesh(name: str = "ShaderBallMesh") -> bpy.types.Mesh:
    """Beveled architectural shader ball with carved cavity groove + plinth ring."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()

    # Main UV sphere body
    bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=24, radius=0.46)
    for v in bm.verts:
        v.co.z += 0.56
        # Carve an equatorial groove to reveal AO cavity darkening & bronze patina
        if abs(v.co.z - 0.56) < 0.055:
            scale = 0.86
            v.co.x *= scale
            v.co.y *= scale

    # Beveled plinth ring at bottom to reveal edge wear + sharp specular transitions
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=36,
        radius1=0.50,
        radius2=0.45,
        depth=0.14,
    )
    for v in ret["verts"]:
        v.co.z += 0.07

    # Chamfered top crown ring
    ret2 = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=28,
        radius1=0.20,
        radius2=0.15,
        depth=0.06,
    )
    for v in ret2["verts"]:
        v.co.z += 1.01

    bm.to_mesh(mesh)
    bm.free()

    for poly in mesh.polygons:
        poly.use_smooth = True
    return mesh


def setup_studio() -> None:
    # Paper-neutral gallery backdrop plane
    bpy.ops.mesh.primitive_plane_add(size=40.0, location=(0.0, 0.0, 0.0))
    bg = bpy.context.active_object
    bg_mat = bpy.data.materials.new("StudioPaper")
    bg_mat.use_nodes = True
    bsdf = bg_mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.76, 0.72, 0.66, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.92
    bg.data.materials.append(bg_mat)

    # Soft world fill
    world = bpy.data.worlds.new("StudioWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg_node = world.node_tree.nodes["Background"]
    bg_node.inputs["Color"].default_value = (0.62, 0.65, 0.70, 1.0)
    bg_node.inputs["Strength"].default_value = 0.55

    # Warm key area light
    bpy.ops.object.light_add(type="AREA", location=(-4.0, -7.5, 9.5))
    key = bpy.context.active_object
    key.data.energy = 1100.0
    key.data.color = (1.0, 0.94, 0.85)
    key.data.size = 6.5
    key.rotation_euler = (math.radians(38), 0.0, math.radians(-24))

    # Cool fill area light
    bpy.ops.object.light_add(type="AREA", location=(6.5, -5.0, 7.0))
    fill = bpy.context.active_object
    fill.data.energy = 420.0
    fill.data.color = (0.82, 0.90, 1.0)
    fill.data.size = 7.5
    fill.rotation_euler = (math.radians(42), 0.0, math.radians(36))

    # Rim light
    bpy.ops.object.light_add(type="SUN", location=(0.0, 6.0, 8.0))
    rim = bpy.context.active_object
    rim.data.energy = 0.9
    rim.data.color = (1.0, 0.96, 0.88)
    rim.rotation_euler = (math.radians(-48), 0.0, 0.0)


def overlay_labels(names: list[str], raw_path: Path, out_path: Path) -> None:
    try:
        from PIL import Image, ImageDraw, ImageFont
    except ImportError:
        raw_path.replace(out_path)
        return

    img = Image.open(raw_path).convert("RGB")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 20)
        title_font = ImageFont.truetype("C:/Windows/Fonts/georgia.ttf", 28)
    except Exception:
        font = ImageFont.load_default()
        title_font = font

    # Top title banner
    draw.rectangle([0, 0, IMG_W, 56], fill=(29, 27, 25))
    draw.text((28, 12), "Our Museum — Phase 9 B4 Shared Material Library (30 Cycles PBR Swatches)", fill=(247, 244, 238), font=title_font)

    # Cell labels matched to orthographic camera bounds
    cell_w = IMG_W / COLS
    cell_h = (IMG_H - 56) / ROWS
    for idx, name in enumerate(names):
        col = idx % COLS
        row = idx // COLS
        spec = MATERIAL_SPECS[name]
        x0 = int(col * cell_w)
        y0 = int(56 + row * cell_h + cell_h - 46)
        draw.rectangle([x0 + 8, y0, int((col + 1) * cell_w) - 8, y0 + 38], fill=(29, 27, 25))
        label = f"{name}  {spec.base_hex}"
        draw.text((x0 + 16, y0 + 8), label, fill=(247, 244, 238), font=font)

    img.save(out_path, "PNG")
    try:
        raw_path.unlink()
    except OSError:
        pass


def main() -> None:
    t0 = time.perf_counter()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    dev = configure_cycles(scene)
    setup_studio()

    names = list_material_names()
    assert len(names) == 30, f"Expected 30 B4 materials, got {len(names)}"

    ball_mesh = create_shader_ball_mesh()
    grid_w = (COLS - 1) * SPACING_X
    grid_h = (ROWS - 1) * SPACING_Y

    for idx, mat_name in enumerate(names):
        col = idx % COLS
        row = idx // COLS
        x = col * SPACING_X - grid_w / 2.0
        y = (grid_h / 2.0) - row * SPACING_Y
        obj = bpy.data.objects.new(f"Swatch_{mat_name}", ball_mesh.copy())
        obj.location = (x, y, 0.0)
        obj.data.materials.append(get_material(mat_name))
        scene.collection.objects.link(obj)

    # Slight tilted orthographic camera for crisp full-grid framing
    bpy.ops.object.camera_add(location=(0.0, -7.8, 12.2), rotation=(math.radians(32.5), 0.0, 0.0))
    cam = bpy.context.active_object
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 10.6
    scene.camera = cam

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(RAW_PATH)
    bpy.ops.render.render(write_still=True)
    overlay_labels(names, RAW_PATH, OUT_PATH)

    elapsed = time.perf_counter() - t0
    size_kb = os.path.getsize(OUT_PATH) / 1024.0
    print(f"SWATCH_RENDER_OK materials={len(names)} device={dev} elapsed_s={elapsed:.2f} size_kb={size_kb:.1f} out={OUT_PATH}")


if __name__ == "__main__":
    main()
