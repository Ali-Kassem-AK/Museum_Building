"""Shared materials & helpers for Greek and Roman Marble (B6.2, prefix `gr_`)."""

from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy

from phase9_lib.materials import get_material, hex_to_linear_rgba

REPO_ROOT = Path(__file__).resolve().parents[4]
THEME_ID = "greek-roman-marble"
GLB_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_OUT_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID


def pigment(
    name: str,
    hex_color: str,
    roughness: float = 0.78,
    metallic: float = 0.0,
    bump_strength: float = 0.08,
    noise_scale: float = 10.0,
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


def gr_materials() -> dict[str, bpy.types.Material]:
    return {
        "marble_white": get_material("M_MARBLE_WHITE"),
        "marble_black": get_material("M_MARBLE_BLACK"),
        "marble_warm": pigment("GR_MARBLE_WARM", "#EDE8DF", roughness=0.32, bump_strength=0.05, noise_scale=7.0),
        "terracotta": get_material("M_TERRACOTTA"),
        "bronze": get_material("M_BRONZE"),
        "gold": get_material("M_GOLD"),
        "foliage": get_material("M_FOLIAGE"),
        "cedar": get_material("M_CEDAR"),
        "rope": pigment("GR_ROPE", "#B9A076", roughness=0.92, bump_strength=0.16, noise_scale=30.0),
        "ember": pigment("GR_EMBER", "#FF7B2F", roughness=0.55, bump_strength=0.0),
        "black_glaze": pigment("GR_BLACK_GLAZE", "#1B1918", roughness=0.22, bump_strength=0.02),
        "sky_pane": pigment("GR_SKY_PANE", "#C7DCF0", roughness=0.15, bump_strength=0.0),
    }


def make_extruded_xz(
    name: str,
    pts_xz: list[tuple[float, float]],
    depth_y: float,
    location: tuple[float, float, float] = (0.0, 0.0, 0.0),
    mat: bpy.types.Material | None = None,
    bevel: float = 0.005,
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    hy = depth_y * 0.5
    front = [bm.verts.new((x, -hy, z)) for x, z in pts_xz]
    back = [bm.verts.new((x, hy, z)) for x, z in pts_xz]
    n = len(pts_xz)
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
