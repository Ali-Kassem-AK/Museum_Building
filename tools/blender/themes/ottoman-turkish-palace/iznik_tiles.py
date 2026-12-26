"""
Theme 16 (ottoman-turkish-palace) — Procedural Iznik Tile Texture & Relief Helper.

Generates authentic 16th-century Iznik ceramic motifs (tulips, carnations, serrated
saz leaves, cintemani three-dots-over-wavy-stripes, turquoise border, 25x25 cm grid
with 2 mm grout joints) using pure Python Pillow/procedural pixel generation.
STRICT RULE: Zero calligraphy, zero tughra, zero sacred text, zero flags, zero persons.
"""

from __future__ import annotations

import math
from pathlib import Path
import bpy


def generate_iznik_tile_image(name: str = "IznikTileTex", size: int = 512) -> bpy.types.Image:
    """Generates a deterministic 2x2 Iznik tile panel image with tulips, carnations, saz leaves, and cintemani."""
    if name in bpy.data.images:
        return bpy.data.images[name]

    img = bpy.data.images.new(name, width=size, height=size, alpha=False)
    pixels = [0.0] * (size * size * 4)

    # Palette (linear-friendly sRGB values)
    white = (0.93, 0.90, 0.84)
    grout = (0.58, 0.54, 0.48)
    cobalt = (0.11, 0.30, 0.54)
    turq = (0.12, 0.54, 0.55)
    coral = (0.72, 0.22, 0.18)
    emerald = (0.18, 0.42, 0.29)
    gold = (0.78, 0.63, 0.30)

    half = size // 2
    for y in range(size):
        ty = (y % half) / half  # 0..1 within single 25cm tile
        row_tile = y // half
        for x in range(size):
            tx = (x % half) / half
            col_tile = x // half

            # 2 mm grout joints between 25x25 cm tiles
            if tx < 0.014 or tx > 0.986 or ty < 0.014 or ty > 0.986:
                r, g, b = grout
            # Outer turquoise & cobalt framing border band
            elif tx < 0.075 or tx > 0.925 or ty < 0.075 or ty > 0.925:
                if (int((tx + ty) * 24) % 2) == 0:
                    r, g, b = turq
                else:
                    r, g, b = cobalt
            elif tx < 0.095 or tx > 0.905 or ty < 0.095 or ty > 0.905:
                r, g, b = gold
            else:
                r, g, b = white
                cx = tx - 0.5
                cy = ty - 0.5
                dist = math.hypot(cx, cy)

                # Alternating tile types: Tulip & Saz Leaf vs Carnation & Cintemani
                if (row_tile + col_tile) % 2 == 0:
                    # Stylized Ottoman Tulip blossom (raised coral red petals + emerald stem)
                    if abs(cx) < 0.025 and -0.32 < cy < 0.02:
                        r, g, b = emerald
                    # Curved serrated saz leaves flanking stem
                    for side in (-1.0, 1.0):
                        lx = cx - side * (0.04 + 0.16 * max(0.0, (cy + 0.28) * 1.4))
                        if -0.28 < cy < 0.12 and abs(lx) < 0.045 * (1.0 - abs(cy + 0.08) * 2.2):
                            r, g, b = turq if (int(cy * 48) % 2 == 0) else emerald
                    # Tulip central chalice + side petals
                    ty_cup = cy - 0.12
                    if -0.14 < ty_cup < 0.22:
                        w_cup = 0.13 * math.sin(max(0.0, min(1.0, (ty_cup + 0.14) / 0.36)) * math.pi)
                        if abs(cx) < w_cup:
                            # Inner cobalt vein & raised coral red petal body
                            if abs(cx) < 0.022 and ty_cup > -0.04:
                                r, g, b = cobalt
                            elif abs(abs(cx) - w_cup * 0.55) < 0.016:
                                r, g, b = white
                            else:
                                r, g, b = coral
                    # Corner cobalt arabesque quarter-rosettes
                    for qx in (-0.40, 0.40):
                        for qy in (-0.40, 0.40):
                            if math.hypot(cx - qx, cy - qy) < 0.11:
                                r, g, b = cobalt
                else:
                    # Cintemani motif (three round orbs over twin wavy bands) + stylized carnation
                    # Twin wavy stripes in cobalt/gold
                    wave_y = -0.14 + 0.035 * math.sin(cx * 22.0)
                    if abs(cy - wave_y) < 0.022 or abs(cy - (wave_y - 0.065)) < 0.018:
                        r, g, b = cobalt
                    # Three cintemani orbs (coral red with white crescent highlight)
                    for ox, oy in ((0.0, 0.16), (-0.13, 0.03), (0.13, 0.03)):
                        d_orb = math.hypot(cx - ox, cy - oy)
                        if d_orb < 0.072:
                            d_inner = math.hypot(cx - ox - 0.018, cy - oy - 0.014)
                            r, g, b = white if d_inner < 0.030 else coral
                    # Fanning carnation petals at top
                    if cy > 0.22 and abs(cx) < 0.20:
                        ang = math.atan2(cy - 0.20, cx)
                        if math.sin(ang * 9.0) > 0.1 and dist < 0.38:
                            r, g, b = turq

            idx = (y * size + x) * 4
            pixels[idx] = r
            pixels[idx + 1] = g
            pixels[idx + 2] = b
            pixels[idx + 3] = 1.0

    img.pixels.foreach_set(pixels)
    img.pack()
    return img


def get_iznik_tile_material(name: str = "M_TR_IZNIK_TILE") -> bpy.types.Material:
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    img = generate_iznik_tile_image("IznikTileTex", 512)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.18
    bsdf.inputs["Coat Weight"].default_value = 0.55
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.18
    nt.links.new(tex.outputs["Color"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat
