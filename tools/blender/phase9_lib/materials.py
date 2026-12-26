"""
Phase 9 B4 Shared Material Library for Blender 5.3.

Implements all 30 named PBR materials from Part B, Section B4 verbatim with:
- Accurate sRGB -> linear hex conversion so exported/rendered tones match spec.
- B2.7 surface realism: +/-6% tonal variation, 70% AO cavity darkening, +8% edge wear
  on stone and wood (via Geometry Pointiness), and subtle roughness variation.
- Blender 5.3-safe ShaderNodeMix (data_type='RGBA') and Principled BSDF sockets.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import bpy


@dataclass(frozen=True)
class MaterialSpec:
    name: str
    base_hex: str
    roughness: float
    metallic: float
    category: str  # "stone" | "wood" | "metal" | "ceramic" | "fabric" | "special"
    vein_hex: str | None = None
    cavity_hex: str | None = None
    rim_hex: str | None = None
    alpha: float = 1.0
    emission_strength: float = 0.0
    notes: str = ""


MATERIAL_SPECS: dict[str, MaterialSpec] = {
    "M_MARBLE_WHITE": MaterialSpec(
        "M_MARBLE_WHITE", "#EAE6DE", 0.30, 0.0, "stone", vein_hex="#A7A39B",
        notes="grey veins #A7A39B, two noise scales",
    ),
    "M_MARBLE_BLACK": MaterialSpec(
        "M_MARBLE_BLACK", "#1E1D1C", 0.25, 0.0, "stone", vein_hex="#D9D6CE",
        notes="thin white veins",
    ),
    "M_MARBLE_ROSE": MaterialSpec(
        "M_MARBLE_ROSE", "#C9998A", 0.30, 0.0, "stone", vein_hex="#F0E6D8",
        notes="cream veins",
    ),
    "M_TRAVERTINE": MaterialSpec(
        "M_TRAVERTINE", "#D8C9AA", 0.60, 0.0, "stone", vein_hex="#B5A382",
        notes="horizontal pores",
    ),
    "M_SANDSTONE": MaterialSpec(
        "M_SANDSTONE", "#C9A26A", 0.85, 0.0, "stone", vein_hex="#AD844D",
        notes="layered strata, chipped edges",
    ),
    "M_LIMESTONE": MaterialSpec(
        "M_LIMESTONE", "#D9CFB8", 0.80, 0.0, "stone", vein_hex="#BEB39A",
        notes="fine grain",
    ),
    "M_GRANITE_RED": MaterialSpec(
        "M_GRANITE_RED", "#8E5A4C", 0.45, 0.0, "stone", vein_hex="#C9A89B",
        notes="speckle",
    ),
    "M_BASALT": MaterialSpec(
        "M_BASALT", "#232326", 0.40, 0.0, "stone", vein_hex="#36363B",
        notes="dense volcanic stone",
    ),
    "M_OAK": MaterialSpec(
        "M_OAK", "#A8794A", 0.55, 0.0, "wood", vein_hex="#7A522C",
        notes="grain follows length",
    ),
    "M_WALNUT": MaterialSpec(
        "M_WALNUT", "#5A3A27", 0.45, 0.0, "wood", vein_hex="#392216",
        notes="rich dark wood grain",
    ),
    "M_EBONY": MaterialSpec(
        "M_EBONY", "#1D1612", 0.35, 0.0, "wood", vein_hex="#362A22",
        notes="tight fine dark grain",
    ),
    "M_CEDAR": MaterialSpec(
        "M_CEDAR", "#7A4A2E", 0.60, 0.0, "wood", vein_hex="#55301B",
        notes="warm aromatic wood grain with knots",
    ),
    "M_PINE_PALE": MaterialSpec(
        "M_PINE_PALE", "#D6B98C", 0.65, 0.0, "wood", vein_hex="#A9885B",
        notes="knots",
    ),
    "M_GOLD": MaterialSpec(
        "M_GOLD", "#C9A24E", 0.32, 1.0, "metal", cavity_hex="#8C6B2C",
        notes="darker in cavities #8C6B2C",
    ),
    "M_BRASS": MaterialSpec(
        "M_BRASS", "#B08D4F", 0.40, 1.0, "metal", cavity_hex="#785B2D",
        notes="brushed satin brass",
    ),
    "M_BRONZE": MaterialSpec(
        "M_BRONZE", "#7A5A38", 0.45, 1.0, "metal", cavity_hex="#4E7A66",
        notes="patina #4E7A66 in cavities",
    ),
    "M_IRON": MaterialSpec(
        "M_IRON", "#2E2D2C", 0.55, 1.0, "metal", cavity_hex="#181716",
        notes="forged iron hammer dimples",
    ),
    "M_STEEL_RUST": MaterialSpec(
        "M_STEEL_RUST", "#7C4A2E", 0.75, 0.6, "metal", vein_hex="#3A3836",
        notes="mixed with #3A3836",
    ),
    "M_PORCELAIN": MaterialSpec(
        "M_PORCELAIN", "#F2F0EA", 0.12, 0.0, "ceramic",
        notes="smooth glossy porcelain glaze",
    ),
    "M_GLAZE_COBALT": MaterialSpec(
        "M_GLAZE_COBALT", "#1F4E79", 0.15, 0.0, "ceramic", vein_hex="#143658",
        notes="cobalt ceramic glaze",
    ),
    "M_GLAZE_TURQ": MaterialSpec(
        "M_GLAZE_TURQ", "#1F7A7A", 0.15, 0.0, "ceramic", vein_hex="#145658",
        notes="turquoise ceramic glaze",
    ),
    "M_TERRACOTTA": MaterialSpec(
        "M_TERRACOTTA", "#B4674A", 0.80, 0.0, "stone", vein_hex="#8E4D35",
        notes="fine clay pores",
    ),
    "M_VELVET_RED": MaterialSpec(
        "M_VELVET_RED", "#6B2430", 0.95, 0.0, "fabric", rim_hex="#A13E4E",
        notes="fresnel sheen lighter rim",
    ),
    "M_VELVET_GREEN": MaterialSpec(
        "M_VELVET_GREEN", "#1F5B48", 0.95, 0.0, "fabric", rim_hex="#3A856D",
        notes="fresnel sheen lighter rim",
    ),
    "M_LINEN": MaterialSpec(
        "M_LINEN", "#E4DCCB", 0.90, 0.0, "fabric", vein_hex="#CEC3AD",
        notes="weave normal",
    ),
    "M_LEATHER": MaterialSpec(
        "M_LEATHER", "#7A452A", 0.55, 0.0, "fabric", vein_hex="#542C18",
        notes="creases and pebbled grain",
    ),
    "M_PLASTER": MaterialSpec(
        "M_PLASTER", "#EFEAE2", 0.92, 0.0, "stone",
        notes="per theme, trowel variation",
    ),
    "M_GLASS_COLOR": MaterialSpec(
        "M_GLASS_COLOR", "#2F4B7C", 0.20, 0.0, "special", emission_strength=0.6,
        notes="per pane, emissive 0.6, no real refraction",
    ),
    "M_WATER": MaterialSpec(
        "M_WATER", "#3D7C82", 0.08, 0.0, "special", alpha=0.8,
        notes="two scrolling normals, alpha 0.8",
    ),
    "M_FOLIAGE": MaterialSpec(
        "M_FOLIAGE", "#5E7A45", 0.80, 0.0, "special",
        notes="3 shades, alpha-tested cards",
    ),
}


def list_material_names() -> list[str]:
    return list(MATERIAL_SPECS.keys())


def _srgb_channel_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_str: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    h = hex_str.strip().lstrip("#")
    if len(h) != 6:
        raise ValueError(f"Expected 6-digit hex color, got {hex_str!r}")
    r = _srgb_channel_to_linear(int(h[0:2], 16) / 255.0)
    g = _srgb_channel_to_linear(int(h[2:4], 16) / 255.0)
    b = _srgb_channel_to_linear(int(h[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def scale_linear_rgba(
    rgba: tuple[float, float, float, float], factor: float
) -> tuple[float, float, float, float]:
    return (
        max(0.0, min(1.0, rgba[0] * factor)),
        max(0.0, min(1.0, rgba[1] * factor)),
        max(0.0, min(1.0, rgba[2] * factor)),
        rgba[3],
    )


def _new_mix_rgba(nodes: bpy.types.Nodes, blend_type: str = "MIX", factor: float = 0.5) -> bpy.types.Node:
    node = nodes.new("ShaderNodeMix")
    node.data_type = "RGBA"
    node.blend_type = blend_type
    node.clamp_result = True
    node.inputs[0].default_value = factor
    return node


def _connect_mix(
    links: bpy.types.NodeLinks,
    mix: bpy.types.Node,
    a_sock_or_val: Any,
    b_sock_or_val: Any,
    fac_sock_or_val: Any = None,
) -> bpy.types.NodeSocket:
    if fac_sock_or_val is not None:
        if isinstance(fac_sock_or_val, bpy.types.NodeSocket):
            links.new(fac_sock_or_val, mix.inputs[0])
        else:
            mix.inputs[0].default_value = float(fac_sock_or_val)
    if isinstance(a_sock_or_val, bpy.types.NodeSocket):
        links.new(a_sock_or_val, mix.inputs[6])
    else:
        mix.inputs[6].default_value = a_sock_or_val
    if isinstance(b_sock_or_val, bpy.types.NodeSocket):
        links.new(b_sock_or_val, mix.inputs[7])
    else:
        mix.inputs[7].default_value = b_sock_or_val
    return mix.outputs[2]


def _make_coords(nodes: bpy.types.Nodes, links: bpy.types.NodeLinks, scale: tuple[float, float, float]) -> bpy.types.NodeSocket:
    tc = nodes.new("ShaderNodeTexCoord")
    mp = nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = scale
    links.new(tc.outputs["Object"], mp.inputs["Vector"])
    return mp.outputs["Vector"]


def _add_bump(
    nodes: bpy.types.Nodes,
    links: bpy.types.NodeLinks,
    height_sock: bpy.types.NodeSocket,
    strength: float,
    distance: float = 0.015,
) -> bpy.types.NodeSocket:
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = distance
    links.new(height_sock, bump.inputs["Height"])
    return bump.outputs["Normal"]


def _apply_variation_ao_wear(
    nodes: bpy.types.Nodes,
    links: bpy.types.NodeLinks,
    color_sock: bpy.types.NodeSocket,
    base_rgba: tuple[float, float, float, float],
    spec: MaterialSpec,
    vec: bpy.types.NodeSocket,
) -> bpy.types.NodeSocket:
    """Applies B2.7 +/-6% tonal variation, +8% edge wear (stone/wood), and 70% AO cavity darkening."""
    # +/-6% subtle surface variation
    n_var = nodes.new("ShaderNodeTexNoise")
    n_var.inputs["Scale"].default_value = 3.6
    n_var.inputs["Detail"].default_value = 4.0
    links.new(vec, n_var.inputs["Vector"])

    low_rgba = scale_linear_rgba(base_rgba, 0.94)
    high_rgba = scale_linear_rgba(base_rgba, 1.06)
    var_mix = _new_mix_rgba(nodes, "MIX", 0.5)
    var_col = _connect_mix(links, var_mix, low_rgba, high_rgba, n_var.outputs["Fac"])
    col_mul = _new_mix_rgba(nodes, "OVERLAY", 0.28)
    cur = _connect_mix(links, col_mul, color_sock, var_col)

    # +8% lighter edge wear on stone and wood via Geometry Pointiness
    if spec.category in ("stone", "wood"):
        geom = nodes.new("ShaderNodeNewGeometry")
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.515
        ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
        ramp.color_ramp.elements[1].position = 0.585
        ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
        links.new(geom.outputs["Pointiness"], ramp.inputs["Fac"])
        edge_mix = _new_mix_rgba(nodes, "MIX", 1.0)
        lighter = scale_linear_rgba(base_rgba, 1.08)
        cur = _connect_mix(links, edge_mix, cur, lighter, ramp.outputs["Color"])

    # AO cavity darkening (70% multiply mix; custom patina/cavity tint for metals)
    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.16
    ao_ramp = nodes.new("ShaderNodeValToRGB")
    ao_ramp.color_ramp.elements[0].position = 0.18
    ao_ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ao_ramp.color_ramp.elements[1].position = 0.90
    ao_ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    links.new(ao.outputs["AO"], ao_ramp.inputs["Fac"])

    if spec.cavity_hex is not None:
        cav_rgba = hex_to_linear_rgba(spec.cavity_hex)
        inv_math = nodes.new("ShaderNodeMath")
        inv_math.operation = "SUBTRACT"
        inv_math.inputs[0].default_value = 1.0
        links.new(ao_ramp.outputs["Color"], inv_math.inputs[1])
        patina_fac = nodes.new("ShaderNodeMath")
        patina_fac.operation = "MULTIPLY"
        patina_fac.inputs[1].default_value = 0.78
        links.new(inv_math.outputs["Value"], patina_fac.inputs[0])
        cav_mix = _new_mix_rgba(nodes, "MIX", 0.78)
        cur = _connect_mix(links, cav_mix, cur, cav_rgba, patina_fac.outputs["Value"])
    elif spec.name != "M_GLASS_COLOR" and spec.name != "M_WATER":
        ao_mix = _new_mix_rgba(nodes, "MULTIPLY", 0.70)
        cur = _connect_mix(links, ao_mix, cur, ao_ramp.outputs["Color"])

    return cur


def _build_roughness_socket(
    nodes: bpy.types.Nodes,
    links: bpy.types.NodeLinks,
    base_rough: float,
    vec: bpy.types.NodeSocket,
    spread: float = 0.08,
) -> bpy.types.NodeSocket:
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9.0
    noise.inputs["Detail"].default_value = 5.0
    links.new(vec, noise.inputs["Vector"])
    mr = nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = 0.25
    mr.inputs["From Max"].default_value = 0.75
    mr.inputs["To Min"].default_value = max(0.03, base_rough - spread)
    mr.inputs["To Max"].default_value = min(0.99, base_rough + spread)
    links.new(noise.outputs["Fac"], mr.inputs["Value"])
    return mr.outputs["Result"]


def get_material(
    name: str,
    *,
    base_hex: str | None = None,
    cache_suffix: str = "",
) -> bpy.types.Material:
    if name not in MATERIAL_SPECS:
        raise KeyError(f"Unknown B4 material name: {name!r}")
    spec = MATERIAL_SPECS[name]
    mat_name = f"{name}{cache_suffix}" if cache_suffix else (
        f"{name}_{base_hex.lstrip('#').upper()}" if base_hex else name
    )
    existing = bpy.data.materials.get(mat_name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=mat_name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (900, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (560, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    effective_hex = base_hex or spec.base_hex
    base_rgba = hex_to_linear_rgba(effective_hex, 1.0)
    bsdf.inputs["Metallic"].default_value = spec.metallic
    bsdf.inputs["Alpha"].default_value = spec.alpha
    if spec.alpha < 1.0:
        mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "HASHED"

    # Base coordinate mapping tuned by material family
    if spec.category == "wood":
        vec = _make_coords(nodes, links, (2.2, 2.2, 10.0))
    elif name == "M_TRAVERTINE":
        vec = _make_coords(nodes, links, (1.6, 1.6, 9.5))
    elif name == "M_SANDSTONE":
        vec = _make_coords(nodes, links, (1.8, 1.8, 7.0))
    else:
        vec = _make_coords(nodes, links, (2.6, 2.6, 2.6))

    # Build primary color & bump patterns per B4 spec
    color_mix = _new_mix_rgba(nodes, "MIX", 0.0)
    color_sock = _connect_mix(links, color_mix, base_rgba, base_rgba, 0.0)
    bump_sock: bpy.types.NodeSocket | None = None
    rough_spread = 0.07

    if name in ("M_MARBLE_WHITE", "M_MARBLE_BLACK", "M_MARBLE_ROSE"):
        wave = nodes.new("ShaderNodeTexWave")
        wave.wave_type = "BANDS"
        wave.bands_direction = "DIAGONAL"
        wave.inputs["Scale"].default_value = 2.6
        wave.inputs["Distortion"].default_value = 9.5
        wave.inputs["Detail"].default_value = 8.0
        wave.inputs["Detail Roughness"].default_value = 0.62
        links.new(vec, wave.inputs["Vector"])

        fine = nodes.new("ShaderNodeTexNoise")
        fine.inputs["Scale"].default_value = 14.0
        fine.inputs["Detail"].default_value = 6.0
        links.new(vec, fine.inputs["Vector"])

        ramp = nodes.new("ShaderNodeValToRGB")
        pos_hi = 0.90 if name == "M_MARBLE_BLACK" else 0.78
        ramp.color_ramp.elements[0].position = pos_hi - 0.14
        ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
        ramp.color_ramp.elements[1].position = pos_hi
        ramp.color_ramp.elements[1].color = (0.75 if name != "M_MARBLE_BLACK" else 0.9, 0.75, 0.75, 1.0)
        links.new(wave.outputs["Fac"], ramp.inputs["Fac"])

        vein_rgba = hex_to_linear_rgba(spec.vein_hex or "#A7A39B")
        m1 = _new_mix_rgba(nodes, "MIX", 1.0)
        color_sock = _connect_mix(links, m1, base_rgba, vein_rgba, ramp.outputs["Color"])
        bump_sock = _add_bump(nodes, links, fine.outputs["Fac"], 0.06, 0.008)
        rough_spread = 0.06

    elif name == "M_TRAVERTINE":
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 7.5
        noise.inputs["Detail"].default_value = 8.0
        noise.inputs["Roughness"].default_value = 0.72
        links.new(vec, noise.inputs["Vector"])
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.30
        ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
        ramp.color_ramp.elements[1].position = 0.65
        ramp.color_ramp.elements[1].color = (0.85, 0.85, 0.85, 1.0)
        links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
        m1 = _new_mix_rgba(nodes, "MIX", 1.0)
        color_sock = _connect_mix(links, m1, base_rgba, hex_to_linear_rgba(spec.vein_hex), ramp.outputs["Color"])
        bump_sock = _add_bump(nodes, links, ramp.outputs["Color"], 0.32, 0.016)

    elif name == "M_SANDSTONE":
        wave = nodes.new("ShaderNodeTexWave")
        wave.wave_type = "BANDS"
        wave.bands_direction = "Z"
        wave.inputs["Scale"].default_value = 4.5
        wave.inputs["Distortion"].default_value = 4.8
        wave.inputs["Detail"].default_value = 7.0
        links.new(vec, wave.inputs["Vector"])
        grit = nodes.new("ShaderNodeTexNoise")
        grit.inputs["Scale"].default_value = 26.0
        grit.inputs["Detail"].default_value = 9.0
        links.new(vec, grit.inputs["Vector"])
        m1 = _new_mix_rgba(nodes, "MIX", 0.55)
        color_sock = _connect_mix(links, m1, base_rgba, hex_to_linear_rgba(spec.vein_hex), wave.outputs["Fac"])
        bump_sock = _add_bump(nodes, links, grit.outputs["Fac"], 0.35, 0.02)

    elif name in ("M_LIMESTONE", "M_TERRACOTTA"):
        grain = nodes.new("ShaderNodeTexNoise")
        grain.inputs["Scale"].default_value = 24.0 if name == "M_LIMESTONE" else 30.0
        grain.inputs["Detail"].default_value = 9.0
        grain.inputs["Roughness"].default_value = 0.72
        links.new(vec, grain.inputs["Vector"])
        m1 = _new_mix_rgba(nodes, "MIX", 0.38)
        color_sock = _connect_mix(links, m1, base_rgba, hex_to_linear_rgba(spec.vein_hex), grain.outputs["Fac"])
        bump_sock = _add_bump(nodes, links, grain.outputs["Fac"], 0.25 if name == "M_LIMESTONE" else 0.32, 0.012)

    elif name == "M_GRANITE_RED":
        vor = nodes.new("ShaderNodeTexVoronoi")
        vor.inputs["Scale"].default_value = 34.0
        links.new(vec, vor.inputs["Vector"])
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.20
        ramp.color_ramp.elements[0].color = hex_to_linear_rgba("#3B2420")
        e_mid = ramp.color_ramp.elements.new(0.55)
        e_mid.color = base_rgba
        ramp.color_ramp.elements[2].position = 0.85
        ramp.color_ramp.elements[2].color = hex_to_linear_rgba(spec.vein_hex)
        links.new(vor.outputs["Color"], ramp.inputs["Fac"])
        color_sock = ramp.outputs["Color"]
        bump_sock = _add_bump(nodes, links, vor.outputs["Distance"], 0.18, 0.008)

    elif name == "M_BASALT":
        n1 = nodes.new("ShaderNodeTexNoise")
        n1.inputs["Scale"].default_value = 28.0
        n1.inputs["Detail"].default_value = 8.0
        links.new(vec, n1.inputs["Vector"])
        m1 = _new_mix_rgba(nodes, "MIX", 0.42)
        color_sock = _connect_mix(links, m1, base_rgba, hex_to_linear_rgba(spec.vein_hex), n1.outputs["Fac"])
        bump_sock = _add_bump(nodes, links, n1.outputs["Fac"], 0.20, 0.010)

    elif spec.category == "wood":
        wave = nodes.new("ShaderNodeTexWave")
        wave.wave_type = "RINGS" if name == "M_PINE_PALE" else "BANDS"
        wave.bands_direction = "X"
        wave.inputs["Scale"].default_value = 4.2 if name != "M_EBONY" else 7.5
        wave.inputs["Distortion"].default_value = 6.2
        wave.inputs["Detail"].default_value = 6.0
        links.new(vec, wave.inputs["Vector"])
        m1 = _new_mix_rgba(nodes, "MIX", 0.48)
        color_sock = _connect_mix(links, m1, base_rgba, hex_to_linear_rgba(spec.vein_hex), wave.outputs["Fac"])
        bump_sock = _add_bump(nodes, links, wave.outputs["Fac"], 0.16, 0.008)

    elif name == "M_IRON":
        vor = nodes.new("ShaderNodeTexVoronoi")
        vor.inputs["Scale"].default_value = 18.0
        links.new(vec, vor.inputs["Vector"])
        bump_sock = _add_bump(nodes, links, vor.outputs["Distance"], 0.22, 0.010)

    elif name == "M_STEEL_RUST":
        n1 = nodes.new("ShaderNodeTexNoise")
        n1.inputs["Scale"].default_value = 6.5
        n1.inputs["Detail"].default_value = 8.0
        n1.inputs["Roughness"].default_value = 0.72
        links.new(vec, n1.inputs["Vector"])
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.34
        ramp.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
        ramp.color_ramp.elements[1].position = 0.62
        ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
        links.new(n1.outputs["Fac"], ramp.inputs["Fac"])
        m1 = _new_mix_rgba(nodes, "MIX", 1.0)
        color_sock = _connect_mix(links, m1, hex_to_linear_rgba(spec.vein_hex), base_rgba, ramp.outputs["Color"])
        bump_sock = _add_bump(nodes, links, n1.outputs["Fac"], 0.30, 0.014)

    elif name in ("M_GOLD", "M_BRASS", "M_BRONZE"):
        brush = nodes.new("ShaderNodeTexNoise")
        brush.inputs["Scale"].default_value = 16.0
        brush.inputs["Detail"].default_value = 6.0
        links.new(vec, brush.inputs["Vector"])
        bump_sock = _add_bump(nodes, links, brush.outputs["Fac"], 0.06, 0.005)
        rough_spread = 0.06

    elif name in ("M_GLAZE_COBALT", "M_GLAZE_TURQ"):
        glaze = nodes.new("ShaderNodeTexNoise")
        glaze.inputs["Scale"].default_value = 5.5
        glaze.inputs["Detail"].default_value = 5.0
        links.new(vec, glaze.inputs["Vector"])
        m1 = _new_mix_rgba(nodes, "MIX", 0.36)
        color_sock = _connect_mix(links, m1, base_rgba, hex_to_linear_rgba(spec.vein_hex), glaze.outputs["Fac"])
        bump_sock = _add_bump(nodes, links, glaze.outputs["Fac"], 0.05, 0.005)
        rough_spread = 0.04

    elif name == "M_PORCELAIN":
        rough_spread = 0.02

    elif name in ("M_VELVET_RED", "M_VELVET_GREEN"):
        lw = nodes.new("ShaderNodeLayerWeight")
        lw.inputs["Blend"].default_value = 0.38
        m1 = _new_mix_rgba(nodes, "MIX", 1.0)
        color_sock = _connect_mix(links, m1, base_rgba, hex_to_linear_rgba(spec.rim_hex), lw.outputs["Facing"])
        nap = nodes.new("ShaderNodeTexNoise")
        nap.inputs["Scale"].default_value = 55.0
        nap.inputs["Detail"].default_value = 8.0
        links.new(vec, nap.inputs["Vector"])
        bump_sock = _add_bump(nodes, links, nap.outputs["Fac"], 0.14, 0.004)
        if "Sheen Weight" in bsdf.inputs:
            bsdf.inputs["Sheen Weight"].default_value = 0.65
            bsdf.inputs["Sheen Roughness"].default_value = 0.45

    elif name == "M_LINEN":
        w1 = nodes.new("ShaderNodeTexWave")
        w1.wave_type = "BANDS"
        w1.bands_direction = "X"
        w1.inputs["Scale"].default_value = 42.0
        links.new(vec, w1.inputs["Vector"])
        w2 = nodes.new("ShaderNodeTexWave")
        w2.wave_type = "BANDS"
        w2.bands_direction = "Y"
        w2.inputs["Scale"].default_value = 42.0
        links.new(vec, w2.inputs["Vector"])
        weave = nodes.new("ShaderNodeMath")
        weave.operation = "MULTIPLY_ADD"
        weave.inputs[1].default_value = 0.5
        links.new(w1.outputs["Fac"], weave.inputs[0])
        links.new(w2.outputs["Fac"], weave.inputs[2])
        m1 = _new_mix_rgba(nodes, "MIX", 0.35)
        color_sock = _connect_mix(links, m1, base_rgba, hex_to_linear_rgba(spec.vein_hex), weave.outputs["Value"])
        bump_sock = _add_bump(nodes, links, weave.outputs["Value"], 0.24, 0.006)

    elif name == "M_LEATHER":
        vor = nodes.new("ShaderNodeTexVoronoi")
        vor.inputs["Scale"].default_value = 32.0
        links.new(vec, vor.inputs["Vector"])
        crease = nodes.new("ShaderNodeTexNoise")
        crease.inputs["Scale"].default_value = 5.0
        crease.inputs["Detail"].default_value = 6.0
        links.new(vec, crease.inputs["Vector"])
        m1 = _new_mix_rgba(nodes, "MIX", 0.35)
        color_sock = _connect_mix(links, m1, base_rgba, hex_to_linear_rgba(spec.vein_hex), crease.outputs["Fac"])
        bump_sock = _add_bump(nodes, links, vor.outputs["Distance"], 0.20, 0.007)

    elif name == "M_PLASTER":
        trowel = nodes.new("ShaderNodeTexNoise")
        trowel.inputs["Scale"].default_value = 6.5
        trowel.inputs["Detail"].default_value = 8.0
        trowel.inputs["Roughness"].default_value = 0.65
        links.new(vec, trowel.inputs["Vector"])
        bump_sock = _add_bump(nodes, links, trowel.outputs["Fac"], 0.16, 0.008)

    elif name == "M_GLASS_COLOR":
        bsdf.inputs["Emission Color"].default_value = base_rgba
        bsdf.inputs["Emission Strength"].default_value = spec.emission_strength
        rough_spread = 0.04

    elif name == "M_WATER":
        r1 = nodes.new("ShaderNodeTexNoise")
        r1.inputs["Scale"].default_value = 8.0
        r1.inputs["Detail"].default_value = 4.0
        links.new(vec, r1.inputs["Vector"])
        r2 = nodes.new("ShaderNodeTexNoise")
        r2.inputs["Scale"].default_value = 19.0
        r2.inputs["Detail"].default_value = 5.0
        links.new(vec, r2.inputs["Vector"])
        add = nodes.new("ShaderNodeMath")
        add.operation = "ADD"
        links.new(r1.outputs["Fac"], add.inputs[0])
        links.new(r2.outputs["Fac"], add.inputs[1])
        bump_sock = _add_bump(nodes, links, add.outputs["Value"], 0.18, 0.008)
        rough_spread = 0.03

    elif name == "M_FOLIAGE":
        leaf = nodes.new("ShaderNodeTexNoise")
        leaf.inputs["Scale"].default_value = 8.5
        leaf.inputs["Detail"].default_value = 5.0
        links.new(vec, leaf.inputs["Vector"])
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.25
        ramp.color_ramp.elements[0].color = hex_to_linear_rgba("#4B6536")
        e_mid = ramp.color_ramp.elements.new(0.55)
        e_mid.color = base_rgba
        ramp.color_ramp.elements[2].position = 0.82
        ramp.color_ramp.elements[2].color = hex_to_linear_rgba("#749158")
        links.new(leaf.outputs["Fac"], ramp.inputs["Fac"])
        color_sock = ramp.outputs["Color"]
        bump_sock = _add_bump(nodes, links, leaf.outputs["Fac"], 0.16, 0.008)

    # Apply B2.7 tonal variation, edge wear, and AO cavity darkening / patina
    final_color = _apply_variation_ao_wear(nodes, links, color_sock, base_rgba, spec, vec)
    links.new(final_color, bsdf.inputs["Base Color"])

    rough_sock = _build_roughness_socket(nodes, links, spec.roughness, vec, spread=rough_spread)
    links.new(rough_sock, bsdf.inputs["Roughness"])

    if bump_sock is not None:
        links.new(bump_sock, bsdf.inputs["Normal"])

    return mat
