"""One-command build of all 18 Industrial Loft (B6.6, prefix `il_`) assets."""

from __future__ import annotations

import math
import sys
from pathlib import Path

import bmesh
import bpy

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[3]
if str(REPO_ROOT / "tools" / "blender") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))

from phase9_lib.materials import get_material, hex_to_linear_rgba
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, make_tube_along_points, revolve_profile, set_smooth
from phase9_lib.statues import build_sculpted_limb

THEME_ID = "industrial-loft"
GLB_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_OUT_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID


def pigment(name: str, hex_color: str, roughness: float = 0.85, metallic: float = 0.0, bump: float = 0.10, emissive: float = 0.0) -> bpy.types.Material:
    ex = bpy.data.materials.get(name)
    if ex is not None:
        return ex
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    c = hex_to_linear_rgba(hex_color)
    bsdf.inputs["Base Color"].default_value = c
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emissive > 0.0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = c
        bsdf.inputs["Emission Strength"].default_value = emissive
    if bump > 0.0:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = 14.0
        b = nt.nodes.new("ShaderNodeBump")
        b.inputs["Strength"].default_value = bump
        b.inputs["Distance"].default_value = 0.006
        nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
        nt.links.new(n.outputs["Fac"], b.inputs["Height"])
        nt.links.new(b.outputs["Normal"], bsdf.inputs["Normal"])
    return m


def il_mats() -> dict[str, bpy.types.Material]:
    return {
        "brick": pigment("IL_BRICK", "#D8D0C4", 0.90, 0.0, 0.16),
        "concrete": pigment("IL_CONCRETE", "#8F8B85", 0.82, 0.0, 0.12),
        "wood": pigment("IL_WOOD", "#5B4636", 0.65, 0.0, 0.10),
        "rust": get_material("M_STEEL_RUST"),
        "iron": get_material("M_IRON"),
        "leather": get_material("M_LEATHER"),
        "brass": get_material("M_BRASS"),
        "plywood": get_material("M_PINE_PALE"),
        "foliage": get_material("M_FOLIAGE"),
        "glass": pigment("IL_GLASS", "#C8D6E2", 0.18, 0.0, 0.0),
        "bulb": pigment("IL_BULB", "#FFD58A", 0.25, 0.0, 0.0, 0.85),
    }


def build_il_brick_wall() -> bpy.types.Object:
    m = il_mats()
    p = [make_beveled_box("ibw", (3.0, 0.22, 3.6), (0.0, 0.0, 1.8), bevel=0.006, segments=1, mat=m["brick"])]
    for ri in range(6):
        p.append(make_beveled_box(f"ibw_e_{ri}", (0.12, 0.25, 0.16), (-1.46, 0.0, 0.4 + ri * 0.5), bevel=0.008, segments=1, mat=m["brick"]))
        p.append(make_beveled_box(f"ibw_r_{ri}", (0.12, 0.25, 0.16), (1.46, 0.0, 0.65 + ri * 0.48), bevel=0.008, segments=1, mat=m["brick"]))
    return join_objects(p, "il_brick_wall")


def build_il_concrete_panel() -> bpy.types.Object:
    m = il_mats()
    p = [make_beveled_box("icp", (3.0, 0.22, 3.6), (0.0, 0.0, 1.8), bevel=0.010, segments=1, mat=m["concrete"])]
    for sx in (-1.1, 0.0, 1.1):
        for sz in (0.7, 1.8, 2.9):
            p.append(revolve_profile(f"icp_h_{sx}_{sz}", [(0.0, -0.12), (0.035, -0.12), (0.035, 0.12), (0.0, 0.12)], segments=8, mat=m["iron"]))
            p[-1].rotation_euler.x = math.pi * 0.5
            p[-1].location = (sx, 0.0, sz)
    return join_objects(p, "il_concrete_panel")


def build_il_window_wall() -> bpy.types.Object:
    m = il_mats()
    hw, dh = 1.15, 2.75
    p = []
    for sx in (-1.0, 1.0):
        p.append(make_beveled_box(f"iww_j_{sx}", (0.12, 0.34, dh), (sx * (hw + 0.06), 0.0, dh * 0.5), bevel=0.006, segments=1, mat=m["iron"]))
    p.append(make_beveled_box("iww_top", (2.42, 0.34, 0.12), (0.0, 0.0, dh + 0.06), bevel=0.006, segments=1, mat=m["iron"]))
    p.append(make_beveled_box("iww_bar", (2.42, 0.36, 0.05), (0.0, 0.0, dh + 0.18), bevel=0.004, segments=1, mat=m["rust"]))
    return join_objects(p, "il_window_wall")


def build_il_column() -> bpy.types.Object:
    m = il_mats()
    # Industrial riveted steel I-beam column (4.8 m tall)
    p = [
        make_beveled_box("ilc_b", (0.56, 0.56, 0.14), (0.0, 0.0, 0.07), bevel=0.008, segments=1, mat=m["concrete"]),
        make_beveled_box("ilc_w", (0.06, 0.28, 4.52), (0.0, 0.0, 2.40), bevel=0.004, segments=1, mat=m["iron"]),
        make_beveled_box("ilc_f1", (0.30, 0.05, 4.52), (0.0, -0.14, 2.40), bevel=0.004, segments=1, mat=m["iron"]),
        make_beveled_box("ilc_f2", (0.30, 0.05, 4.52), (0.0, 0.14, 2.40), bevel=0.004, segments=1, mat=m["iron"]),
        make_beveled_box("ilc_cap", (0.48, 0.48, 0.14), (0.0, 0.0, 4.73), bevel=0.008, segments=1, mat=m["rust"]),
    ]
    for rz in [0.5 + i * 0.48 for i in range(9)]:
        for rx in (-0.09, 0.09):
            p.append(make_beveled_box(f"ilc_rv_{rz:.1f}_{rx:.2f}", (0.025, 0.36, 0.025), (rx, 0.0, rz), bevel=0.004, segments=1, mat=m["rust"]))
    return join_objects(p, "il_column")


def build_il_truss() -> bpy.types.Object:
    m = il_mats()
    p = [
        make_beveled_box("ilt_b", (3.0, 0.16, 0.08), (0.0, 0.0, 0.04), bevel=0.004, segments=1, mat=m["iron"]),
        make_beveled_box("ilt_t", (3.0, 0.16, 0.08), (0.0, 0.0, 0.56), bevel=0.004, segments=1, mat=m["iron"]),
    ]
    for i in range(6):
        x0 = -1.5 + i * 0.5
        p.append(make_tube_along_points(f"ilt_d_{i}", [(x0, 0.0, 0.06), (x0 + 0.5, 0.0, 0.54 if i % 2 == 0 else 0.06)], radii=0.022, sides=4, mat=m["rust"]))
        p.append(make_beveled_box(f"ilt_v_{i}", (0.05, 0.14, 0.52), (x0, 0.0, 0.30), bevel=0.0, segments=1, mat=m["iron"]))
    return join_objects(p, "il_truss")


def build_il_duct() -> bpy.types.Object:
    m = il_mats()
    d = revolve_profile("ild_m", [(0.24, -1.4), (0.24, 1.4)], segments=14, mat=m["concrete"], cap_bottom=True, cap_top=True)
    d.rotation_euler.y = math.pi * 0.5
    p = [d]
    for sx in (-1.0, 0.0, 1.0):
        st = revolve_profile(f"ild_s_{sx}", [(0.25, sx - 0.04), (0.265, sx), (0.25, sx + 0.04)], segments=14, mat=m["iron"])
        st.rotation_euler.y = math.pi * 0.5
        p.append(st)
    return join_objects(p, "il_duct")


def build_il_pipes() -> bpy.types.Object:
    m = il_mats()
    p = []
    for z, mat in ((0.2, m["rust"]), (0.42, m["iron"])):
        t = revolve_profile(f"ilp_{z}", [(0.055, -1.2), (0.055, 1.2)], segments=10, mat=mat)
        t.rotation_euler.y = math.pi * 0.5
        t.location = (0.0, 0.0, z)
        p.append(t)
    # Red rust valve wheel
    pts = [(math.cos(a) * 0.14, -0.10, 0.20 + math.sin(a) * 0.14) for a in (k * math.tau / 12 for k in range(13))]
    p.append(make_tube_along_points("ilp_vw", pts, radii=0.016, sides=6, mat=m["rust"], use_nurbs=False))
    return join_objects(p, "il_pipes")


def _make_gear(name: str, r: float, teeth: int, thick: float, loc: tuple[float, float, float], mat: bpy.types.Material) -> bpy.types.Object:
    p = [revolve_profile(f"{name}_ring", [(r * 0.65, -thick * 0.5), (r, -thick * 0.5), (r, thick * 0.5), (r * 0.65, thick * 0.5)], segments=max(12, teeth), mat=mat)]
    p.append(revolve_profile(f"{name}_hub", [(0.0, -thick * 0.8), (r * 0.22, -thick * 0.8), (r * 0.22, thick * 0.8), (0.0, thick * 0.8)], segments=10, mat=mat))
    for i in range(4):
        ang = (i / 4) * math.tau
        sp = make_beveled_box(f"{name}_sp_{i}", (r * 1.4, thick * 0.6, r * 0.12), (0.0, 0.0, 0.0), bevel=0.004, segments=1, mat=mat)
        sp.rotation_euler.z = ang
        p.append(sp)
    for ti in range(teeth):
        ang = (ti / teeth) * math.tau
        th = make_beveled_box(f"{name}_t_{ti}", (r * 0.18, r * 0.14, thick * 0.9), (math.cos(ang) * (r + r * 0.07), math.sin(ang) * (r + r * 0.07), 0.0), bevel=0.003, segments=1, mat=mat)
        th.rotation_euler.z = ang
        p.append(th)
    o = join_objects(p, name)
    o.rotation_euler.x = math.pi * 0.5
    o.location = loc
    return o


def build_il_gears() -> bpy.types.Object:
    """HERO: 2.2 m kinetic gear sculpture with 7 true-tooth gears, mounting frame & steel axles."""
    m = il_mats()
    p = [
        make_beveled_box("ilg_pl", (1.28, 0.68, 0.20), (0.0, 0.0, 0.10), bevel=0.014, mat=m["concrete"]),
        make_beveled_box("ilg_fr1", (0.12, 0.14, 1.92), (-0.42, 0.0, 1.16), bevel=0.008, mat=m["iron"]),
        make_beveled_box("ilg_fr2", (0.12, 0.14, 1.92), (0.42, 0.0, 1.16), bevel=0.008, mat=m["iron"]),
        make_beveled_box("ilg_topb", (0.98, 0.12, 0.08), (0.0, 0.0, 2.02), bevel=0.006, mat=m["iron"]),
        make_beveled_box("ilg_midb", (0.98, 0.10, 0.07), (0.0, 0.0, 1.38), bevel=0.006, mat=m["iron"]),
        make_beveled_box("ilg_lowb", (0.98, 0.10, 0.07), (0.0, 0.0, 0.84), bevel=0.006, mat=m["iron"]),
        make_beveled_box("ilg_spn", (0.10, 0.10, 1.92), (0.0, 0.0, 1.16), bevel=0.006, mat=m["iron"]),
        _make_gear("ilg_g1", 0.54, 14, 0.08, (0.0, 0.0, 1.38), m["rust"]),
        _make_gear("ilg_g2", 0.32, 10, 0.07, (-0.46, -0.09, 1.72), m["brass"]),
        _make_gear("ilg_g3", 0.28, 9, 0.07, (0.44, 0.09, 1.68), m["iron"]),
        _make_gear("ilg_g4", 0.24, 8, 0.06, (-0.36, 0.10, 0.86), m["brass"]),
        _make_gear("ilg_g5", 0.34, 11, 0.07, (0.34, -0.10, 0.82), m["rust"]),
        _make_gear("ilg_g6", 0.18, 7, 0.06, (0.0, -0.12, 1.98), m["brass"]),
        _make_gear("ilg_g7", 0.20, 8, 0.06, (0.0, 0.12, 0.62), m["iron"]),
    ]
    # Axle pins joining every gear hub cleanly through the frame spine
    for ax_x, ax_z in ((0.0, 1.38), (-0.42, 1.72), (0.42, 1.68), (-0.38, 0.86), (0.38, 0.82), (0.0, 1.98), (0.0, 0.62)):
        pin = revolve_profile(f"ilg_pin_{ax_x:.2f}_{ax_z:.2f}", [(0.028, -0.17), (0.028, 0.17)], segments=8, mat=m["brass"])
        pin.rotation_euler.x = math.pi * 0.5
        pin.location = (ax_x, 0.0, ax_z)
        p.append(pin)
    return join_objects(p, "il_gears")


def build_il_sofa() -> bpy.types.Object:
    m = il_mats()
    p = [
        make_beveled_box("ils_b", (1.92, 0.82, 0.18), (0.0, 0.0, 0.26), bevel=0.025, mat=m["leather"]),
        make_beveled_box("ils_bk", (1.92, 0.22, 0.56), (0.0, 0.30, 0.58), bevel=0.045, segments=2, mat=m["leather"]),
        make_beveled_box("ils_al", (0.22, 0.82, 0.44), (-0.85, 0.0, 0.48), bevel=0.040, mat=m["leather"]),
        make_beveled_box("ils_ar", (0.22, 0.82, 0.44), (0.85, 0.0, 0.48), bevel=0.040, mat=m["leather"]),
    ]
    for sx in (-0.84, 0.84):
        for sy in (-0.32, 0.32):
            p.append(make_beveled_box(f"ils_l_{sx}_{sy}", (0.055, 0.055, 0.18), (sx, sy, 0.09), bevel=0.004, mat=m["iron"]))
    return join_objects(p, "il_sofa")


def build_il_table() -> bpy.types.Object:
    m = il_mats()
    p = [make_beveled_box("iltb_top", (1.36, 0.72, 0.09), (0.0, 0.0, 0.42), bevel=0.010, mat=m["wood"])]
    for sx in (-0.58, 0.58):
        for sy in (-0.28, 0.28):
            p.append(make_beveled_box(f"iltb_lg_{sx}_{sy}", (0.06, 0.06, 0.30), (sx, sy, 0.23), bevel=0.004, mat=m["iron"]))
            w = revolve_profile(f"iltb_wh_{sx}_{sy}", [(0.0, -0.02), (0.055, 0.0), (0.0, 0.02)], segments=10, mat=m["rust"])
            w.rotation_euler.x = math.pi * 0.5
            w.location = (sx, sy, 0.055)
            p.append(w)
    return join_objects(p, "il_table")


def build_il_projector() -> bpy.types.Object:
    m = il_mats()
    p = [make_beveled_box("ilpr_st", (0.08, 0.08, 0.92), (0.0, 0.0, 0.46), bevel=0.006, mat=m["iron"])]
    for i in range(3):
        ang = (i / 3) * math.tau
        p.append(make_tube_along_points(f"ilpr_l_{i}", [(math.cos(ang) * 0.30, math.sin(ang) * 0.30, 0.02), (0.0, 0.0, 0.40)], radii=0.018, sides=6, mat=m["iron"]))
    p.append(make_beveled_box("ilpr_bd", (0.28, 0.44, 0.28), (0.0, 0.0, 1.06), bevel=0.018, mat=m["rust"]))
    lens = revolve_profile("ilpr_ln", [(0.045, -0.24), (0.062, -0.36)], segments=12, mat=m["brass"])
    lens.rotation_euler.x = math.pi * 0.5
    lens.location = (0.0, 0.0, 1.06)
    p.append(lens)
    for ry in (-0.12, 0.14):
        reel = revolve_profile(f"ilpr_rl_{ry}", [(0.0, -0.025), (0.16, 0.0), (0.0, 0.025)], segments=14, mat=m["iron"])
        reel.rotation_euler.y = math.pi * 0.5
        reel.location = (0.16, ry, 1.28)
        p.append(reel)
    return join_objects(p, "il_projector")


def build_il_crates() -> bpy.types.Object:
    m = il_mats()
    p = [
        make_beveled_box("ilcr_1", (0.56, 0.56, 0.44), (-0.14, 0.0, 0.22), bevel=0.010, mat=m["plywood"]),
        make_beveled_box("ilcr_2", (0.44, 0.44, 0.36), (0.26, 0.08, 0.18), bevel=0.010, mat=m["wood"]),
        make_beveled_box("ilcr_3", (0.40, 0.40, 0.32), (-0.10, 0.02, 0.60), bevel=0.010, mat=m["plywood"]),
    ]
    return join_objects(p, "il_crates")


def build_il_monstera() -> bpy.types.Object:
    m = il_mats()
    p = [revolve_profile("ilm_dr", [(0.24, 0.0), (0.26, 0.56), (0.24, 0.58)], segments=16, mat=m["rust"])]
    for i in range(6):
        ang = (i / 6) * math.tau
        p.append(make_tube_along_points(f"ilm_s_{i}", [(0.0, 0.0, 0.52), (math.cos(ang) * 0.26, math.sin(ang) * 0.26, 0.96 + (i % 2) * 0.18)], radii=0.014, sides=5, mat=m["foliage"]))
        lf = make_beveled_box(f"ilm_lf_{i}", (0.24, 0.28, 0.025), (math.cos(ang) * 0.34, math.sin(ang) * 0.34, 0.98 + (i % 2) * 0.18), bevel=0.010, segments=1, mat=m["foliage"])
        lf.rotation_euler.z = ang
        lf.rotation_euler.x = 0.45
        p.append(lf)
    return join_objects(p, "il_monstera")


def build_il_pendant() -> bpy.types.Object:
    m = il_mats()
    p = [
        revolve_profile("ilpn_rod", [(0.015, 0.48), (0.015, 0.96)], segments=8, mat=m["iron"]),
        revolve_profile("ilpn_dm", [(0.08, 0.48), (0.24, 0.38), (0.30, 0.24), (0.26, 0.24), (0.20, 0.36), (0.06, 0.46)], segments=18, mat=m["iron"]),
        revolve_profile("ilpn_b", [(0.0, 0.22), (0.065, 0.30), (0.04, 0.38), (0.0, 0.40)], segments=10, mat=m["bulb"]),
    ]
    return join_objects(p, "il_pendant")


def build_il_bicycle() -> bpy.types.Object:
    m = il_mats()
    p = []
    for sx in (-0.54, 0.54):
        pts = [(sx + math.cos(a) * 0.34, 0.0, 0.36 + math.sin(a) * 0.34) for a in (k * math.tau / 18 for k in range(19))]
        p.append(make_tube_along_points(f"ilbi_w_{sx}", pts, radii=0.022, sides=6, mat=m["iron"], use_nurbs=False))
    p.append(make_tube_along_points("ilbi_f1", [(-0.54, 0.0, 0.36), (-0.12, 0.0, 0.34), (0.34, 0.0, 0.68), (-0.18, 0.0, 0.68), (-0.54, 0.0, 0.36)], radii=0.016, sides=6, mat=m["rust"], use_nurbs=False))
    p.append(make_tube_along_points("ilbi_f2", [(0.54, 0.0, 0.36), (0.34, 0.0, 0.68), (0.32, 0.0, 0.86)], radii=0.016, sides=6, mat=m["rust"], use_nurbs=False))
    p.append(make_beveled_box("ilbi_seat", (0.20, 0.10, 0.045), (-0.20, 0.0, 0.78), bevel=0.014, mat=m["leather"]))
    p.append(make_tube_along_points("ilbi_hb", [(0.32, -0.22, 0.88), (0.32, 0.0, 0.86), (0.32, 0.22, 0.88)], radii=0.014, sides=6, mat=m["brass"], use_nurbs=False))
    return join_objects(p, "il_bicycle")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material, corner_mat: bpy.types.Material) -> bpy.types.Object:
    w, h, bw, dp = 1.20, 0.90, 0.056, 0.058
    hw, hh = w * 0.5, h * 0.5
    p = [
        make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.004, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.004, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.004, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.004, segments=1, mat=bar_mat),
    ]
    for sx in (-hw + 0.028, hw - 0.028):
        for sz in (-hh + 0.028, hh - 0.028):
            p.append(make_beveled_box(f"{asset_id}_b_{sx:.2f}_{sz:.2f}", (0.028, dp + 0.016, 0.028), (sx, -0.006, sz), bevel=0.004, segments=1, mat=corner_mat))
    return join_objects(p, asset_id)


import enrich_part2


def main() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
    mf = il_mats
    specs = [
        ("il_brick_wall", build_il_brick_wall, "arch", (0.0, 0.0, 0.4)),
        ("il_concrete_panel", build_il_concrete_panel, "arch", (0.0, 0.0, 0.4)),
        ("il_window_wall", build_il_window_wall, "arch", (0.0, 0.0, 1.3)),
        ("il_column", build_il_column, "arch", (0.0, 0.0, 1.8)),
        ("il_truss", build_il_truss, "arch", (0.0, 0.0, 0.1)),
        ("il_duct", build_il_duct, "arch", (0.0, 0.0, 0.1)),
        ("il_pipes", build_il_pipes, "arch", (0.0, 0.0, 0.1)),
        ("il_gears", build_il_gears, "hero", (0.0, 0.0, 0.5)),
        ("il_sofa", build_il_sofa, "furniture", (0.0, 0.0, 0.2)),
        ("il_table", build_il_table, "furniture", (0.0, 0.0, 0.15)),
        ("il_projector", build_il_projector, "furniture", (0.0, 0.0, 0.4)),
        ("il_crates", build_il_crates, "small", (0.0, 0.0, 0.15)),
        ("il_monstera", build_il_monstera, "furniture", (0.0, 0.0, 0.35)),
        ("il_pendant", build_il_pendant, "small", (0.0, 0.0, 0.25)),
        ("il_bicycle", build_il_bicycle, "furniture", (0.0, 0.0, 0.35)),
        ("il_frame_1", lambda: _build_frame("il_frame_1", mf()["iron"], mf()["brass"]), "arch", (0.0, 0.0, 0.2)),
        ("il_frame_2", lambda: _build_frame("il_frame_2", mf()["plywood"], mf()["iron"]), "arch", (0.0, 0.0, 0.2)),
        ("il_frame_3", lambda: _build_frame("il_frame_3", mf()["glass"], mf()["brass"]), "arch", (0.0, 0.0, 0.2)),
    ]
    for aid, fn, cls, coff in specs:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        obj = fn()
        meta = export_asset_pipeline(
            obj,
            asset_id=aid,
            theme_id=THEME_ID,
            asset_class=cls,
            glb_out_dir=GLB_OUT_DIR,
            proof_out_dir=PROOF_OUT_DIR,
            bake_maps=True,
            closeup_target_offset=coff,
            samples=16,
            reference_notes=[f"Industrial Loft B6.6 asset ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)

    enrich_part2.main()


if __name__ == "__main__":
    main()
