"""
Shared helpers and Egyptian Temple pigment materials (B6.9).
Uses Phase 9 B4 materials (`M_SANDSTONE`, `M_GRANITE_RED`, `M_GOLD`,
`M_GLAZE_COBALT`, `M_GLAZE_TURQ`) plus calm matte mineral pigments for
red ochre (#A84A32), deep lapis ceiling plaster (#1F3A5F), warm sand drift,
and dark recessed mortar.
"""

from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

from phase9_lib.materials import get_material, hex_to_linear_rgba

REPO_ROOT = Path(__file__).resolve().parents[4]
GLB_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / "egyptian-temple" / "models"
PROOF_OUT_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / "egyptian-temple"


def get_pigment_material(
    name: str,
    hex_color: str,
    roughness: float = 0.86,
    metallic: float = 0.0,
    bump_strength: float = 0.14,
) -> bpy.types.Material:
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    base_rgba = hex_to_linear_rgba(hex_color)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness

    tc = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9.0
    noise.inputs["Detail"].default_value = 5.0
    noise.inputs["Roughness"].default_value = 0.6
    links.new(tc.outputs["Object"], noise.inputs["Vector"])

    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    dark = (base_rgba[0] * 0.86, base_rgba[1] * 0.86, base_rgba[2] * 0.86, 1.0)
    light = (min(1.0, base_rgba[0] * 1.07), min(1.0, base_rgba[1] * 1.07), min(1.0, base_rgba[2] * 1.07), 1.0)
    mix.inputs[6].default_value = dark
    mix.inputs[7].default_value = light
    links.new(noise.outputs["Fac"], mix.inputs[0])
    links.new(mix.outputs[2], bsdf.inputs["Base Color"])

    if bump_strength > 0.0:
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.008
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def egy_materials() -> dict[str, bpy.types.Material]:
    return {
        "sandstone": get_material("M_SANDSTONE"),
        "granite_red": get_material("M_GRANITE_RED"),
        "gold": get_material("M_GOLD"),
        "cobalt": get_material("M_GLAZE_COBALT"),
        "turquoise": get_material("M_GLAZE_TURQ"),
        "ochre": get_pigment_material("EGY_OCHRE", "#A84A32", roughness=0.85, bump_strength=0.14),
        "lapis": get_pigment_material("EGY_LAPIS", "#1F3A5F", roughness=0.88, bump_strength=0.10),
        "sand_drift": get_pigment_material("EGY_SAND_DRIFT", "#D7B882", roughness=0.94, bump_strength=0.18),
        "mortar": get_pigment_material("EGY_DARK_MORTAR", "#5C462E", roughness=0.95, bump_strength=0.12),
        "sandstone_dark": get_pigment_material("EGY_SANDSTONE_DARK", "#A8834E", roughness=0.88, bump_strength=0.18),
        "statue_stone": get_pigment_material("EGY_STATUE_STONE", "#CCA66D", roughness=0.78, bump_strength=0.07),
    }


def make_extruded_polygon(
    name: str,
    points_xz: list[tuple[float, float]],
    depth_y: float,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    mat: bpy.types.Material | None = None,
    bevel: float = 0.004,
) -> bpy.types.Object:
    """Extrudes a 2D (x, z) silhouette centered along Y with clean bevelled face edges."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    half = depth_y * 0.5
    front = [bm.verts.new((x, -half, z)) for x, z in points_xz]
    back = [bm.verts.new((x, half, z)) for x, z in points_xz]
    n = len(points_xz)
    for i in range(n):
        ni = (i + 1) % n
        bm.faces.new((front[i], front[ni], back[ni], back[i]))
    bm.faces.new(front)
    bm.faces.new(list(reversed(back)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    bpy.context.scene.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    if bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 1
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32.0)
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def make_five_point_star(
    name: str,
    outer_r: float = 0.068,
    inner_r: float = 0.026,
    thickness: float = 0.018,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    mat: bpy.types.Material | None = None,
) -> bpy.types.Object:
    """Creates a crisp raised 3D five-point Egyptian ceiling star facing downward (-Z)."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    ring_top = []
    ring_bot = []
    for i in range(10):
        ang = math.radians(90 + i * 36)
        r = outer_r if i % 2 == 0 else inner_r
        ring_top.append(bm.verts.new((math.cos(ang) * r, math.sin(ang) * r, thickness * 0.5)))
        ring_bot.append(bm.verts.new((math.cos(ang) * r, math.sin(ang) * r, -thickness * 0.5)))
    center_bot = bm.verts.new((0.0, 0.0, -thickness * 0.85))
    center_top = bm.verts.new((0.0, 0.0, thickness * 0.5))

    for i in range(10):
        ni = (i + 1) % 10
        bm.faces.new((ring_top[i], ring_top[ni], ring_bot[ni], ring_bot[i]))
        bm.faces.new((center_bot, ring_bot[ni], ring_bot[i]))
        bm.faces.new((center_top, ring_top[i], ring_top[ni]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    bpy.context.scene.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def ensure_dirs() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
