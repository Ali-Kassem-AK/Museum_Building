"""Shared materials & helpers for Grand Classic Gallery (B6.1, prefix `gg_`)."""

from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy

from phase9_lib.materials import get_material, hex_to_linear_rgba

REPO_ROOT = Path(__file__).resolve().parents[4]
THEME_ID = "grand-gallery"
GLB_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_OUT_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID


def pigment(
    name: str,
    hex_color: str,
    roughness: float = 0.85,
    metallic: float = 0.0,
    bump_strength: float = 0.10,
    noise_scale: float = 12.0,
) -> bpy.types.Material:
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    rgba = hex_to_linear_rgba(hex_color)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness

    tc = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 4.0
    noise.inputs["Roughness"].default_value = 0.55
    links.new(tc.outputs["Object"], noise.inputs["Vector"])

    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs[6].default_value = (rgba[0] * 0.90, rgba[1] * 0.90, rgba[2] * 0.90, 1.0)
    mix.inputs[7].default_value = (min(1.0, rgba[0] * 1.06), min(1.0, rgba[1] * 1.06), min(1.0, rgba[2] * 1.06), 1.0)
    links.new(noise.outputs["Fac"], mix.inputs[0])
    links.new(mix.outputs[2], bsdf.inputs["Base Color"])

    if bump_strength > 0.0:
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.005
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def gg_materials() -> dict[str, bpy.types.Material]:
    return {
        "marble_white": get_material("M_MARBLE_WHITE"),
        "oak": get_material("M_OAK"),
        "walnut": get_material("M_WALNUT"),
        "ebony": get_material("M_EBONY"),
        "gold": get_material("M_GOLD"),
        "brass": get_material("M_BRASS"),
        "velvet_red": get_material("M_VELVET_RED"),
        "cobalt": get_material("M_GLAZE_COBALT"),
        "porcelain": get_material("M_PORCELAIN"),
        "sage": pigment("GG_SAGE_FABRIC", "#5E6B5C", roughness=0.92, bump_strength=0.14, noise_scale=28.0),
        "cream": pigment("GG_CREAM_WOOD", "#E9E0CC", roughness=0.72, bump_strength=0.06, noise_scale=10.0),
        "cream_soft": pigment("GG_CREAM_PLASTER", "#EFE8D8", roughness=0.88, bump_strength=0.06, noise_scale=8.0),
        "crystal": pigment("GG_CRYSTAL", "#EBF2F7", roughness=0.12, metallic=0.1, bump_strength=0.0),
        "wax": pigment("GG_WAX", "#F4EFE2", roughness=0.68, bump_strength=0.04),
        "flame": pigment("GG_FLAME", "#FFD480", roughness=0.40, bump_strength=0.0),
        "statue_marble": pigment("GG_STATUE_MARBLE", "#ECE8E0", roughness=0.34, bump_strength=0.04, noise_scale=8.0),
    }


def make_extruded_xz(
    name: str,
    points_xz: list[tuple[float, float]],
    depth_y: float,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    mat: bpy.types.Material | None = None,
    bevel: float = 0.005,
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    hy = depth_y * 0.5
    front = [bm.verts.new((x, -hy, z)) for x, z in points_xz]
    back = [bm.verts.new((x, hy, z)) for x, z in points_xz]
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


def ensure_dirs() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
