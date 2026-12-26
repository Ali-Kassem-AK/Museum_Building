"""One-command build of all 19 Japanese Zen (B6.11, prefix `jp_`) assets."""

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

THEME_ID = "japanese-zen"
GLB_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_OUT_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID


def pigment(name: str, hex_color: str, roughness: float = 0.85, metallic: float = 0.0, emissive: float = 0.0) -> bpy.types.Material:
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
    return m


def jp_mats() -> dict[str, bpy.types.Material]:
    return {
        "plaster": pigment("JP_PLASTER", "#E9E4D8", 0.90),
        "wood_dark": pigment("JP_WOOD_DARK", "#4A3A2C", 0.65),
        "hinoki": pigment("JP_HINOKI", "#C9AC82", 0.60),
        "tatami": pigment("JP_TATAMI", "#B9B183", 0.88),
        "paper": pigment("JP_PAPER", "#F6F2E8", 0.88, 0.0, 0.14),
        "persimmon": pigment("JP_PERSIMMON", "#C4622D", 0.68),
        "stone": pigment("JP_STONE", "#85847E", 0.88),
        "gravel": pigment("JP_GRAVEL", "#CBC7BE", 0.92),
        "moss": pigment("JP_MOSS", "#5A7245", 0.92),
        "bamboo": pigment("JP_BAMBOO", "#7C9154", 0.58),
        "bronze": get_material("M_BRONZE"),
        "iron": get_material("M_IRON"),
        "water": get_material("M_WATER"),
        "glow": pigment("JP_GLOW", "#FFE4B0", 0.30, 0.0, 0.72),
    }


def build_jp_shoji() -> bpy.types.Object:
    m = jp_mats()
    hw, dh = 1.08, 2.38
    p = []
    for sx in (-1.0, 1.0):
        p.append(make_beveled_box(f"jps_j_{sx}", (0.14, 0.24, dh), (sx * (hw + 0.07), 0.0, dh * 0.5), bevel=0.008, segments=1, mat=m["wood_dark"]))
    p.append(make_beveled_box("jps_t", (2.44, 0.26, 0.14), (0.0, 0.0, dh + 0.07), bevel=0.008, segments=1, mat=m["wood_dark"]))
    p.append(make_beveled_box("jps_tr", (2.44, 0.28, 0.08), (0.0, 0.0, dh + 0.32), bevel=0.006, segments=1, mat=m["wood_dark"]))
    for i in range(6):
        p.append(make_beveled_box(f"jps_l_{i}", (0.04, 0.08, 0.24), (-1.0 + i * 0.40, 0.0, dh + 0.20), bevel=0.004, segments=1, mat=m["wood_dark"]))
    return join_objects(p, "jp_shoji")


def build_jp_post_beam() -> bpy.types.Object:
    m = jp_mats()
    return join_objects([
        make_beveled_box("jppb_b", (0.26, 0.26, 0.12), (0.0, 0.0, 0.06), bevel=0.008, segments=1, mat=m["stone"]),
        make_beveled_box("jppb_p", (0.18, 0.18, 3.30), (0.0, 0.0, 1.77), bevel=0.008, segments=1, mat=m["wood_dark"]),
        make_beveled_box("jppb_peg", (0.22, 0.06, 0.06), (0.0, 0.0, 2.84), bevel=0.006, segments=1, mat=m["hinoki"]),
        make_beveled_box("jppb_bm", (0.96, 0.20, 0.18), (0.0, 0.0, 3.30), bevel=0.008, segments=1, mat=m["wood_dark"]),
    ], "jp_post_beam")


def build_jp_tatami() -> bpy.types.Object:
    m = jp_mats()
    p = [make_beveled_box("jpt_b", (3.0, 3.0, 0.05), (0.0, 0.0, 0.025), bevel=0.0, segments=1, mat=m["wood_dark"])]
    for sx, sy, w, d in ((-0.75, -0.75, 1.44, 1.44), (0.75, -0.75, 1.44, 1.44), (-0.75, 0.75, 1.44, 1.44), (0.75, 0.75, 1.44, 1.44)):
        p.append(make_beveled_box(f"jpt_m_{sx:.1f}_{sy:.1f}", (w, d, 0.022), (sx, sy, 0.060), bevel=0.004, segments=1, mat=m["tatami"]))
    return join_objects(p, "jp_tatami")


def build_jp_lattice_ceiling() -> bpy.types.Object:
    m = jp_mats()
    p = [make_beveled_box("jplc_bg", (3.0, 3.0, 0.06), (0.0, 0.0, 0.12), bevel=0.0, segments=1, mat=m["plaster"])]
    for i in range(5):
        off = -1.2 + i * 0.6
        p.append(make_beveled_box(f"jplc_x_{i}", (3.0, 0.06, 0.08), (0.0, off, 0.04), bevel=0.004, segments=1, mat=m["wood_dark"]))
        p.append(make_beveled_box(f"jplc_y_{i}", (0.06, 3.0, 0.08), (off, 0.0, 0.04), bevel=0.004, segments=1, mat=m["wood_dark"]))
    return join_objects(p, "jp_lattice_ceiling")


def build_jp_engawa() -> bpy.types.Object:
    m = jp_mats()
    p = []
    for i in range(5):
        p.append(make_beveled_box(f"jpe_{i}", (2.4, 0.18, 0.045), (0.0, -0.4 + i * 0.2, 0.10), bevel=0.006, segments=1, mat=m["hinoki"]))
    return join_objects(p, "jp_engawa")


def build_jp_fusuma() -> bpy.types.Object:
    m = jp_mats()
    return join_objects([
        make_beveled_box("jpf_p", (1.20, 0.05, 2.00), (0.0, 0.0, 1.00), bevel=0.006, segments=1, mat=m["paper"]),
        make_beveled_box("jpf_f", (1.24, 0.07, 0.06), (0.0, 0.0, 0.03), bevel=0.004, segments=1, mat=m["wood_dark"]),
        make_beveled_box("jpf_ft", (1.24, 0.07, 0.06), (0.0, 0.0, 1.98), bevel=0.004, segments=1, mat=m["wood_dark"]),
        revolve_profile("jpf_pull", [(0.0, -0.035), (0.045, -0.035), (0.045, -0.025)], segments=12, mat=m["iron"]),
    ], "jp_fusuma")


def build_jp_garden() -> bpy.types.Object:
    """HERO (B6.11): Raked gravel bed w/ concentric rings, 3 mossy rocks & 2.0 m 5-tier stone pagoda lantern."""
    m = jp_mats()
    p = [
        make_beveled_box("jpg_frame", (2.10, 1.56, 0.10), (0.0, 0.0, 0.05), bevel=0.010, segments=1, mat=m["wood_dark"]),
        make_beveled_box("jpg_grv", (1.96, 1.42, 0.08), (0.0, 0.0, 0.06), bevel=0.0, segments=1, mat=m["gravel"]),
    ]
    # Concentric raked gravel grooves
    for r in (0.38, 0.56, 0.72):
        p.append(revolve_profile(f"jpg_rg_{r:.2f}", [(r - 0.02, 0.095), (r, 0.125), (r + 0.02, 0.095)], segments=24, mat=m["gravel"]))
    # Three asymmetrical mossy garden boulders
    for i, (rx, ry, rz, sx, sy, sz) in enumerate(((-0.56, 0.24, 0.24, 0.24, 0.18, 0.18), (0.58, -0.22, 0.19, 0.20, 0.16, 0.13), (-0.42, -0.34, 0.15, 0.14, 0.12, 0.10))):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
        for v in bm.verts:
            v.co.x *= sx
            v.co.y *= sy
            v.co.z *= sz
        me = bpy.data.meshes.new(f"jpg_rk_{i}")
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(f"jpg_rk_{i}", me)
        o.location = (rx, ry, rz)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(m["moss"] if i == 0 else m["stone"])
        set_smooth(o, 45.0)
        p.append(o)
    # 5-tier stone pagoda lantern (2.0 m tall)
    p.append(make_beveled_box("jpg_pb", (0.54, 0.54, 0.18), (0.0, 0.0, 0.18), bevel=0.014, mat=m["stone"]))
    p.append(revolve_profile("jpg_ps", [(0.16, 0.27), (0.14, 0.72), (0.20, 0.78)], segments=12, mat=m["stone"]))
    for ti in range(5):
        tz = 0.78 + ti * 0.22
        w = 0.46 - ti * 0.06
        p.append(make_beveled_box(f"jpg_t_{ti}", (w, w, 0.11), (0.0, 0.0, tz + 0.06), bevel=0.012, mat=m["glow"] if ti == 0 else m["stone"]))
        p.append(make_beveled_box(f"jpg_r_{ti}", (w + 0.18, w + 0.18, 0.06), (0.0, 0.0, tz + 0.15), bevel=0.016, mat=m["moss"] if ti == 2 else m["stone"]))
    p.append(revolve_profile("jpg_fin", [(0.08, 1.88), (0.05, 1.98), (0.0, 2.08)], segments=10, mat=m["stone"]))
    return join_objects(p, "jp_garden")


def build_jp_crane_pair() -> bpy.types.Object:
    m = jp_mats()
    p = [make_beveled_box("jpc_pl", (0.76, 0.42, 0.10), (0.0, 0.0, 0.05), bevel=0.010, mat=m["wood_dark"])]
    for sx, h_top in ((-0.18, 1.12), (0.18, 0.94)):
        p.append(make_tube_along_points(f"jpc_l1_{sx}", [(sx - 0.04, 0.0, 0.10), (sx - 0.02, 0.0, 0.48)], radii=0.012, sides=6, mat=m["bronze"]))
        p.append(make_tube_along_points(f"jpc_l2_{sx}", [(sx + 0.04, 0.0, 0.10), (sx + 0.02, 0.0, 0.48)], radii=0.012, sides=6, mat=m["bronze"]))
        p.append(build_sculpted_limb(f"jpc_bd_{sx}", [(sx - 0.16, 0.0, 0.50), (sx, 0.0, 0.54), (sx + 0.14, 0.0, 0.62)], [(0.04, 0.04), (0.085, 0.075), (0.05, 0.05)], segments=10, mat=m["bronze"]))
        p.append(make_tube_along_points(f"jpc_nk_{sx}", [(sx + 0.12, 0.0, 0.60), (sx + 0.08, 0.0, 0.86), (sx + 0.18, 0.0, h_top)], radii=[0.024, 0.016, 0.020], sides=8, mat=m["bronze"]))
        p.append(make_tube_along_points(f"jpc_bk_{sx}", [(sx + 0.19, 0.0, h_top), (sx + 0.34, 0.0, h_top - 0.02)], radii=[0.012, 0.003], sides=6, mat=m["persimmon"]))
    return join_objects(p, "jp_crane_pair")


def build_jp_bonsai() -> bpy.types.Object:
    m = jp_mats()
    p = [
        make_beveled_box("jpb_pot", (0.58, 0.42, 0.14), (0.0, 0.0, 0.07), bevel=0.014, mat=m["stone"]),
        make_tube_along_points("jpb_tr", [(0.0, 0.0, 0.12), (-0.12, 0.04, 0.36), (0.06, -0.02, 0.58), (0.22, 0.02, 0.72)], radii=[0.048, 0.036, 0.026, 0.018], sides=8, mat=m["wood_dark"]),
    ]
    for i, (cx, cy, cz, rx, rz) in enumerate(((-0.18, 0.04, 0.48, 0.22, 0.08), (0.04, -0.04, 0.64, 0.20, 0.07), (0.26, 0.02, 0.76, 0.22, 0.08))):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
        for v in bm.verts:
            v.co.x *= rx
            v.co.y *= rx * 0.78
            v.co.z *= rz
        me = bpy.data.meshes.new(f"jpb_p_{i}")
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(f"jpb_p_{i}", me)
        o.location = (cx, cy, cz)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(m["moss"])
        set_smooth(o, 50.0)
        p.append(o)
    return join_objects(p, "jp_bonsai")


def build_jp_tsukubai() -> bpy.types.Object:
    m = jp_mats()
    return join_objects([
        revolve_profile("jptk_b", [(0.24, 0.0), (0.30, 0.24), (0.28, 0.42), (0.20, 0.42), (0.18, 0.26)], segments=14, mat=m["stone"]),
        revolve_profile("jptk_w", [(0.0, 0.36), (0.20, 0.36)], segments=14, mat=m["water"]),
        revolve_profile("jptk_p", [(0.032, 0.0), (0.030, 0.68)], segments=8, mat=m["bamboo"]),
        make_tube_along_points("jptk_sp", [(0.0, 0.26, 0.64), (0.0, 0.02, 0.56)], radii=0.022, sides=8, mat=m["bamboo"]),
    ], "jp_tsukubai")


def build_jp_tokonoma() -> bpy.types.Object:
    m = jp_mats()
    return join_objects([
        make_beveled_box("jpto_b", (1.20, 0.46, 0.14), (0.0, 0.0, 0.07), bevel=0.008, segments=1, mat=m["hinoki"]),
        revolve_profile("jpto_v", [(0.08, 0.14), (0.14, 0.30), (0.09, 0.46), (0.06, 0.52)], segments=16, mat=m["persimmon"]),
        make_tube_along_points("jpto_br", [(0.0, 0.0, 0.48), (-0.16, 0.0, 0.78), (-0.30, 0.04, 0.94)], radii=[0.014, 0.010, 0.006], sides=6, mat=m["wood_dark"]),
    ], "jp_tokonoma")


def build_jp_andon() -> bpy.types.Object:
    m = jp_mats()
    p = [
        make_beveled_box("jpa_b", (0.28, 0.28, 0.05), (0.0, 0.0, 0.025), bevel=0.006, segments=1, mat=m["wood_dark"]),
        make_beveled_box("jpa_sh", (0.22, 0.22, 0.44), (0.0, 0.0, 0.42), bevel=0.004, segments=1, mat=m["glow"]),
    ]
    for sx in (-0.12, 0.12):
        for sy in (-0.12, 0.12):
            p.append(make_beveled_box(f"jpa_p_{sx}_{sy}", (0.024, 0.024, 0.66), (sx, sy, 0.34), bevel=0.003, segments=1, mat=m["wood_dark"]))
    return join_objects(p, "jp_andon")


def build_jp_byobu() -> bpy.types.Object:
    m = jp_mats()
    p = []
    for i, (x, ang) in enumerate(((-0.56, 0.28), (0.0, -0.18), (0.56, 0.24))):
        pnl = make_beveled_box(f"jpby_{i}", (0.58, 0.036, 1.48), (x, 0.0, 0.76), bevel=0.004, segments=1, mat=m["paper"])
        pnl.rotation_euler.z = ang
        p.append(pnl)
        bd = make_beveled_box(f"jpby_f_{i}", (0.60, 0.046, 0.06), (x, 0.0, 0.03), bevel=0.004, segments=1, mat=m["wood_dark"])
        bd.rotation_euler.z = ang
        p.append(bd)
    return join_objects(p, "jp_byobu")


def build_jp_table() -> bpy.types.Object:
    m = jp_mats()
    p = [make_beveled_box("jptb_t", (1.20, 0.72, 0.05), (0.0, 0.0, 0.34), bevel=0.008, segments=1, mat=m["wood_dark"])]
    for sx in (-0.48, 0.48):
        for sy in (-0.26, 0.26):
            p.append(make_beveled_box(f"jptb_l_{sx}_{sy}", (0.065, 0.065, 0.32), (sx, sy, 0.16), bevel=0.006, segments=1, mat=m["wood_dark"]))
    p.append(revolve_profile("jptb_kt", [(0.06, 0.365), (0.10, 0.42), (0.06, 0.48)], segments=12, mat=m["iron"]))
    for sx in (-0.18, 0.18):
        b = revolve_profile(f"jptb_bw_{sx}", [(0.04, 0.365), (0.06, 0.42), (0.05, 0.43)], segments=12, mat=m["persimmon"])
        b.location = (sx, 0.06, 0.0)
        p.append(b)
    return join_objects(p, "jp_table")


def build_jp_bamboo() -> bpy.types.Object:
    m = jp_mats()
    p = [make_beveled_box("jpba_pl", (0.76, 0.34, 0.24), (0.0, 0.0, 0.12), bevel=0.012, segments=1, mat=m["stone"])]
    for i, (bx, h) in enumerate(((-0.24, 1.92), (-0.08, 2.24), (0.10, 1.78), (0.24, 2.08))):
        p.append(revolve_profile(f"jpba_s_{i}", [(0.028, 0.20), (0.024, h)], segments=10, mat=m["bamboo"]))
        p[-1].location = (bx, (i % 2 - 0.5) * 0.08, 0.0)
    return join_objects(p, "jp_bamboo")


def build_jp_bridge() -> bpy.types.Object:
    m = jp_mats()
    p = []
    for i in range(9):
        u = (i / 8) * 2.0 - 1.0
        p.append(make_beveled_box(f"jpbr_{i}", (0.22, 0.90, 0.05), (u * 0.88, 0.0, 0.08 + (1.0 - u * u) * 0.20), bevel=0.006, segments=1, mat=m["hinoki"]))
    return join_objects(p, "jp_bridge")


def build_jp_zabuton() -> bpy.types.Object:
    m = jp_mats()
    return join_objects([
        make_beveled_box("jpz_1", (0.56, 0.56, 0.08), (-0.28, 0.0, 0.04), bevel=0.024, segments=2, mat=m["persimmon"]),
        make_beveled_box("jpz_2", (0.56, 0.56, 0.08), (0.28, 0.0, 0.04), bevel=0.024, segments=2, mat=m["tatami"]),
    ], "jp_zabuton")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material, scroll: bool = False) -> bpy.types.Object:
    m = jp_mats()
    w, h, bw, dp = 1.20, 0.90, 0.048, 0.048
    hw, hh = w * 0.5, h * 0.5
    p = [
        make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.006, segments=1, mat=bar_mat),
    ]
    if scroll:
        for sz in (-hh - 0.03, hh + 0.03):
            rl = revolve_profile(f"{asset_id}_rl_{sz:.2f}", [(0.024, -0.68), (0.024, 0.68)], segments=10, mat=m["wood_dark"], cap_bottom=True, cap_top=True)
            rl.rotation_euler.y = math.pi * 0.5
            rl.location = (0.0, -0.01, sz)
            p.append(rl)
    return join_objects(p, asset_id)


import enrich_part2


def main() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
    mf = jp_mats
    specs = [
        ("jp_shoji", build_jp_shoji, "arch", (0.0, 0.0, 1.2)),
        ("jp_post_beam", build_jp_post_beam, "arch", (0.0, 0.0, 1.5)),
        ("jp_tatami", build_jp_tatami, "arch", (0.0, 0.0, 0.0)),
        ("jp_lattice_ceiling", build_jp_lattice_ceiling, "arch", (0.0, 0.0, 0.05)),
        ("jp_engawa", build_jp_engawa, "arch", (0.0, 0.0, 0.05)),
        ("jp_fusuma", build_jp_fusuma, "arch", (0.0, 0.0, 0.8)),
        ("jp_garden", build_jp_garden, "hero", (0.0, 0.0, 0.6)),
        ("jp_crane_pair", build_jp_crane_pair, "statue", (0.0, 0.0, 0.4)),
        ("jp_bonsai", build_jp_bonsai, "small", (0.0, 0.0, 0.25)),
        ("jp_tsukubai", build_jp_tsukubai, "small", (0.0, 0.0, 0.25)),
        ("jp_tokonoma", build_jp_tokonoma, "furniture", (0.0, 0.0, 0.3)),
        ("jp_andon", build_jp_andon, "small", (0.0, 0.0, 0.25)),
        ("jp_byobu", build_jp_byobu, "furniture", (0.0, 0.0, 0.5)),
        ("jp_table", build_jp_table, "furniture", (0.0, 0.0, 0.2)),
        ("jp_bamboo", build_jp_bamboo, "furniture", (0.0, 0.0, 0.6)),
        ("jp_bridge", build_jp_bridge, "furniture", (0.0, 0.0, 0.1)),
        ("jp_zabuton", build_jp_zabuton, "small", (0.0, 0.0, 0.04)),
        ("jp_frame_1", lambda: _build_frame("jp_frame_1", mf()["tatami"], True), "arch", (0.0, 0.0, 0.2)),
        ("jp_frame_2", lambda: _build_frame("jp_frame_2", mf()["wood_dark"], False), "arch", (0.0, 0.0, 0.2)),
        ("jp_frame_3", lambda: _build_frame("jp_frame_3", mf()["hinoki"], False), "arch", (0.0, 0.0, 0.2)),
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
            reference_notes=[f"Japanese Zen B6.11 asset ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta["lod0_tris"], meta["lod0_kb"], meta["lod1_tris"], meta["lod1_kb"], meta["budget_ok"])

    enrich_part2.main()


if __name__ == "__main__":
    main()
