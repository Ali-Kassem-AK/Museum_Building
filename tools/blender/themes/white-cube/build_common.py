"""Shared materials & helpers for White Cube (B6.5, prefix `wc_`)."""

from __future__ import annotations

from pathlib import Path

import bpy

from phase9_lib.materials import get_material, hex_to_linear_rgba

REPO_ROOT = Path(__file__).resolve().parents[4]
THEME_ID = "white-cube"
GLB_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_OUT_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID


def pigment(name: str, hex_color: str, roughness: float = 0.85, metallic: float = 0.0, bump_strength: float = 0.05, noise_scale: float = 16.0) -> bpy.types.Material:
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
    noise.inputs["Detail"].default_value = 3.0
    links.new(tc.outputs["Object"], noise.inputs["Vector"])
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs[6].default_value = (rgba[0] * 0.94, rgba[1] * 0.94, rgba[2] * 0.94, 1.0)
    mix.inputs[7].default_value = (min(1.0, rgba[0] * 1.04), min(1.0, rgba[1] * 1.04), min(1.0, rgba[2] * 1.04), 1.0)
    links.new(noise.outputs["Fac"], mix.inputs[0])
    links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    if bump_strength > 0.0:
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.004
        links.new(noise.outputs["Fac"], bump.inputs["Height"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def wc_materials() -> dict[str, bpy.types.Material]:
    return {
        "marble_white": get_material("M_MARBLE_WHITE"),
        "plaster": pigment("WC_PLASTER", "#F4F3F0", roughness=0.92, bump_strength=0.04),
        "concrete": pigment("WC_CONCRETE", "#BDB9B2", roughness=0.78, bump_strength=0.08),
        "steel_black": pigment("WC_BLACK", "#1B1B1B", roughness=0.38, metallic=0.85, bump_strength=0.02),
        "leather": get_material("M_LEATHER"),
        "ash": get_material("M_PINE_PALE"),
        "bronze_dark": pigment("WC_BRONZE_DARK", "#242220", roughness=0.32, metallic=0.92, bump_strength=0.03),
        "stone_a": pigment("WC_STONE_A", "#8E8A84", roughness=0.22, bump_strength=0.02),
        "stone_b": pigment("WC_STONE_B", "#524E4A", roughness=0.20, bump_strength=0.02),
        "stone_c": pigment("WC_STONE_C", "#D4CFC7", roughness=0.24, bump_strength=0.02),
        "olive": pigment("WC_OLIVE", "#6B7B58", roughness=0.82, bump_strength=0.08),
        "brass": get_material("M_BRASS"),
        "terracotta": pigment("WC_TERRACOTTA", "#A85D43", roughness=0.80, bump_strength=0.08),
        "ceramic": get_material("M_PORCELAIN"),
    }


def ensure_dirs() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
