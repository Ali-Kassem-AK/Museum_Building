"""One-command build of all 18 Cozy Cottage (B6.15, prefix `cc_`) assets."""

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

THEME_ID = "cozy-cottage"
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


def cc_mats() -> dict[str, bpy.types.Material]:
    return {
        "butter": pigment("CC_BUTTER", "#EFE3C8", 0.90),
        "honey": pigment("CC_HONEY", "#A9713F", 0.62),
        "berry": pigment("CC_BERRY", "#8C3B45", 0.88),
        "moss": pigment("CC_MOSS", "#6F7F63", 0.88),
        "stone": pigment("CC_STONE", "#9D9589", 0.90),
        "oak": get_material("M_OAK"),
        "walnut": get_material("M_WALNUT"),
        "iron": get_material("M_IRON"),
        "brass": get_material("M_BRASS"),
        "linen": get_material("M_LINEN"),
        "ceramic": get_material("M_PORCELAIN"),
        "fire": pigment("CC_FIRE", "#FFA242", 0.35, 0.0, 0.95),
    }


def build_cc_beams() -> bpy.types.Object:
    m = cc_mats()
    p = []
    for sx in (-1.0, 0.0, 1.0):
        p.append(make_beveled_box(f"ccb_{sx}", (0.20, 3.0, 0.22), (sx, 0.0, 0.11), bevel=0.014, segments=1, mat=m["walnut"]))
    return join_objects(p, "cc_beams")


def build_cc_wainscot() -> bpy.types.Object:
    m = cc_mats()
    p = [
        make_beveled_box("ccw_bg", (3.0, 0.14, 0.96), (0.0, 0.0, 0.48), bevel=0.004, segments=1, mat=m["moss"]),
        make_beveled_box("ccw_cap", (3.0, 0.18, 0.06), (0.0, 0.0, 0.98), bevel=0.008, segments=1, mat=m["butter"]),
    ]
    for i in range(12):
        p.append(make_beveled_box(f"ccw_b_{i}", (0.06, 0.17, 0.92), (-1.38 + i * 0.25, 0.0, 0.48), bevel=0.004, segments=1, mat=m["moss"]))
    return join_objects(p, "cc_wainscot")


def build_cc_window() -> bpy.types.Object:
    m = cc_mats()
    return join_objects([
        make_beveled_box("ccwi_f", (1.36, 0.22, 1.48), (0.0, 0.0, 1.44), bevel=0.010, segments=1, mat=m["butter"]),
        make_beveled_box("ccwi_g", (1.14, 0.24, 1.26), (0.0, 0.0, 1.44), bevel=0.0, segments=1, mat=m["linen"]),
        make_beveled_box("ccwi_mx", (1.18, 0.26, 0.05), (0.0, 0.0, 1.44), bevel=0.004, segments=1, mat=m["butter"]),
        make_beveled_box("ccwi_my", (0.05, 0.26, 1.28), (0.0, 0.0, 1.44), bevel=0.004, segments=1, mat=m["butter"]),
        make_beveled_box("ccwi_bx", (1.38, 0.28, 0.22), (0.0, -0.14, 0.68), bevel=0.010, segments=1, mat=m["honey"]),
    ], "cc_window")


def build_cc_door() -> bpy.types.Object:
    m = cc_mats()
    hw, dh = 1.08, 2.48
    p = []
    for sx in (-1.0, 1.0):
        p.append(make_beveled_box(f"ccd_j_{sx}", (0.20, 0.34, dh), (sx * (hw + 0.10), 0.0, dh * 0.5), bevel=0.014, segments=1, mat=m["honey"]))
        p.append(make_beveled_box(f"ccd_h_{sx}", (0.12, 0.36, 0.06), (sx * (hw + 0.08), -0.02, 0.68), bevel=0.004, segments=1, mat=m["iron"]))
    p.append(make_beveled_box("ccd_l", (2.56, 0.36, 0.22), (0.0, 0.0, dh + 0.11), bevel=0.014, segments=1, mat=m["walnut"]))
    return join_objects(p, "cc_door")


def build_cc_floor() -> bpy.types.Object:
    m = cc_mats()
    p = [make_beveled_box("ccfl_b", (3.0, 3.0, 0.06), (0.0, 0.0, 0.03), bevel=0.0, segments=1, mat=m["honey"])]
    for i in range(6):
        p.append(make_beveled_box(f"ccfl_p_{i}", (2.98, 0.46, 0.015), (0.0, -1.25 + i * 0.50, 0.065), bevel=0.005, segments=1, mat=m["honey"] if i % 2 == 0 else m["oak"]))
    return join_objects(p, "cc_floor")


def build_cc_fireplace() -> bpy.types.Object:
    """HERO (B6.15): 2.3 m rounded stone cottage fireplace w/ heavy oak mantel, iron grate, logs & glowing embers."""
    m = cc_mats()
    p = [
        make_beveled_box("ccfp_ht", (1.84, 0.72, 0.14), (0.0, -0.08, 0.07), bevel=0.018, mat=m["stone"]),
        make_beveled_box("ccfp_bk", (1.56, 0.26, 2.24), (0.0, 0.22, 1.12), bevel=0.018, mat=m["stone"]),
    ]
    # Rounded cobble piers flanking firebox
    for sx in (-0.64, 0.64):
        for zi in range(5):
            p.append(make_beveled_box(f"ccfp_s_{sx}_{zi}", (0.36, 0.42, 0.26), (sx, -0.02, 0.26 + zi * 0.24), bevel=0.055, segments=2, mat=m["stone"]))
    # Chimney breast + heavy oak mantel beam
    p.append(make_beveled_box("ccfp_mt", (1.76, 0.54, 0.16), (0.0, -0.04, 1.44), bevel=0.016, mat=m["walnut"]))
    p.append(make_beveled_box("ccfp_ch", (1.16, 0.36, 0.84), (0.0, 0.06, 1.92), bevel=0.028, mat=m["stone"]))
    # Logs & warm glowing flame core
    for lx in (-0.16, 0.0, 0.16):
        lg = revolve_profile(f"ccfp_lg_{lx}", [(0.065, -0.18), (0.065, 0.18)], segments=8, mat=m["walnut"], cap_bottom=True, cap_top=True)
        lg.rotation_euler.y = math.pi * 0.5
        lg.location = (lx, -0.04, 0.22)
        p.append(lg)
    p.append(make_beveled_box("ccfp_fl", (0.42, 0.18, 0.34), (0.0, -0.02, 0.38), bevel=0.045, segments=2, mat=m["fire"]))
    return join_objects(p, "cc_fireplace")


def build_cc_cat() -> bpy.types.Object:
    """B6.15 fallback: cozy folded berry knit blanket inside woven wicker basket on braided mat."""
    m = cc_mats()
    return join_objects([
        revolve_profile("ccbs_w", [(0.26, 0.0), (0.34, 0.18), (0.32, 0.24), (0.28, 0.24), (0.22, 0.04)], segments=16, mat=m["honey"]),
        make_beveled_box("ccbs_k1", (0.42, 0.36, 0.12), (0.0, 0.0, 0.14), bevel=0.040, segments=2, mat=m["berry"]),
        make_beveled_box("ccbs_k2", (0.34, 0.28, 0.10), (0.04, -0.02, 0.24), bevel=0.036, segments=2, mat=m["linen"]),
    ], "cc_cat")


def build_cc_wingback() -> bpy.types.Object:
    m = cc_mats()
    p = [
        make_beveled_box("ccwb_s", (0.76, 0.68, 0.18), (0.0, 0.0, 0.38), bevel=0.032, mat=m["berry"]),
        make_beveled_box("ccwb_b", (0.74, 0.16, 0.68), (0.0, 0.26, 0.78), bevel=0.032, mat=m["berry"]),
        make_beveled_box("ccwb_al", (0.14, 0.62, 0.26), (-0.34, 0.0, 0.56), bevel=0.026, mat=m["berry"]),
        make_beveled_box("ccwb_ar", (0.14, 0.62, 0.26), (0.34, 0.0, 0.56), bevel=0.026, mat=m["berry"]),
    ]
    for sx in (-0.30, 0.30):
        for sy in (-0.24, 0.24):
            p.append(revolve_profile(f"ccwb_l_{sx}_{sy}", [(0.028, 0.0), (0.038, 0.32)], segments=8, mat=m["walnut"]))
            p[-1].location = (sx, sy, 0.0)
    return join_objects(p, "cc_wingback")


def build_cc_rocker() -> bpy.types.Object:
    m = cc_mats()
    p = [
        make_beveled_box("ccrk_s", (0.60, 0.52, 0.08), (0.0, 0.0, 0.42), bevel=0.016, mat=m["honey"]),
        make_beveled_box("ccrk_b", (0.58, 0.06, 0.58), (0.0, 0.24, 0.74), bevel=0.012, mat=m["honey"]),
    ]
    for sx in (-0.26, 0.26):
        p.append(make_tube_along_points(f"ccrk_r_{sx}", [(sx, -0.44, 0.08), (sx, 0.0, 0.02), (sx, 0.44, 0.08)], radii=0.026, sides=8, mat=m["walnut"]))
        p.append(make_beveled_box(f"ccrk_l_{sx}", (0.045, 0.42, 0.40), (sx, 0.0, 0.22), bevel=0.008, mat=m["walnut"]))
    return join_objects(p, "cc_rocker")


def build_cc_bookshelf() -> bpy.types.Object:
    m = cc_mats()
    p = []
    for sx in (-0.54, 0.54):
        p.append(make_beveled_box(f"ccbs_v_{sx}", (0.05, 0.32, 1.88), (sx, 0.0, 0.94), bevel=0.006, segments=1, mat=m["honey"]))
    for sz in (0.12, 0.56, 1.00, 1.44, 1.86):
        p.append(make_beveled_box(f"ccbs_h_{sz:.2f}", (1.12, 0.32, 0.045), (0.0, 0.0, sz), bevel=0.006, segments=1, mat=m["honey"]))
    b_mats = [m["berry"], m["moss"], m["walnut"], m["linen"]]
    for s_idx, sz in enumerate((0.14, 0.58, 1.02, 1.46)):
        for bi in range(8):
            bh = 0.22 + ((bi + s_idx) % 3) * 0.05
            p.append(make_beveled_box(f"ccbk_{s_idx}_{bi}", (0.055, 0.20, bh), (-0.42 + bi * 0.11, -0.02, sz + bh * 0.5), bevel=0.004, segments=1, mat=b_mats[(bi + s_idx) % 4]))
    return join_objects(p, "cc_bookshelf")


def build_cc_clock() -> bpy.types.Object:
    m = cc_mats()
    bezel = revolve_profile("cccl_bz", [(0.0, -0.01), (0.155, -0.01), (0.155, 0.025), (0.0, 0.025)], segments=18, mat=m["brass"])
    bezel.rotation_euler.x = math.pi * 0.5
    bezel.location = (0.0, -0.175, 1.72)
    dial = revolve_profile("cccl_d", [(0.0, -0.01), (0.135, -0.01), (0.135, 0.03), (0.0, 0.03)], segments=18, mat=m["linen"])
    dial.rotation_euler.x = math.pi * 0.5
    dial.location = (0.0, -0.180, 1.72)
    pend = revolve_profile("cccl_pd", [(0.0, -0.01), (0.065, -0.01), (0.065, 0.018), (0.0, 0.018)], segments=14, mat=m["brass"])
    pend.rotation_euler.x = math.pi * 0.5
    pend.location = (0.0, -0.148, 0.72)
    return join_objects([
        make_beveled_box("cccl_b", (0.48, 0.34, 0.32), (0.0, 0.0, 0.16), bevel=0.014, mat=m["walnut"]),
        make_beveled_box("cccl_m", (0.38, 0.28, 1.18), (0.0, 0.0, 0.91), bevel=0.012, mat=m["walnut"]),
        make_beveled_box("cccl_h", (0.48, 0.34, 0.44), (0.0, 0.0, 1.72), bevel=0.016, mat=m["walnut"]),
        make_beveled_box("cccl_cr", (0.54, 0.38, 0.06), (0.0, 0.0, 1.96), bevel=0.010, mat=m["walnut"]),
        bezel,
        dial,
        make_beveled_box("cccl_h1", (0.014, 0.014, 0.09), (0.0, -0.195, 1.755), bevel=0.002, mat=m["iron"]),
        make_beveled_box("cccl_h2", (0.075, 0.014, 0.014), (0.032, -0.195, 1.72), bevel=0.002, mat=m["iron"]),
        make_beveled_box("cccl_pr", (0.012, 0.012, 0.56), (0.0, -0.145, 1.00), bevel=0.002, mat=m["brass"]),
        pend,
    ], "cc_clock")


def build_cc_tea_table() -> bpy.types.Object:
    m = cc_mats()
    p = [
        revolve_profile("cctt_b", [(0.24, 0.0), (0.06, 0.24), (0.06, 0.52)], segments=14, mat=m["honey"]),
        revolve_profile("cctt_t", [(0.0, 0.52), (0.48, 0.52), (0.48, 0.56), (0.0, 0.56)], segments=18, mat=m["honey"]),
        revolve_profile("cctt_p", [(0.055, 0.56), (0.09, 0.64), (0.05, 0.72), (0.0, 0.75)], segments=12, mat=m["ceramic"]),
    ]
    return join_objects(p, "cc_tea_table")


def build_cc_jugs() -> bpy.types.Object:
    m = cc_mats()
    p = []
    for sx, h, mat in ((-0.16, 0.42, m["ceramic"]), (0.14, 0.34, m["berry"])):
        j = revolve_profile(f"ccjg_{sx}", [(0.08, 0.0), (0.12, h * 0.45), (0.07, h * 0.85), (0.09, h)], segments=14, mat=mat)
        j.location = (sx, 0.0, 0.0)
        p.append(j)
    return join_objects(p, "cc_jugs")


def build_cc_braided_rug() -> bpy.types.Object:
    m = cc_mats()
    return join_objects([
        revolve_profile("ccbr_1", [(0.0, 0.0), (1.12, 0.0), (1.12, 0.020), (0.0, 0.020)], segments=20, mat=m["berry"]),
        revolve_profile("ccbr_2", [(0.0, 0.021), (0.76, 0.021)], segments=20, mat=m["moss"]),
        revolve_profile("ccbr_3", [(0.0, 0.023), (0.38, 0.023)], segments=20, mat=m["linen"]),
    ], "cc_braided_rug")


def build_cc_logbasket() -> bpy.types.Object:
    m = cc_mats()
    p = [revolve_profile("cclb_b", [(0.20, 0.0), (0.28, 0.32), (0.25, 0.34)], segments=14, mat=m["honey"])]
    for lx in (-0.10, 0.0, 0.10):
        lg = revolve_profile(f"cclb_l_{lx}", [(0.048, 0.12), (0.048, 0.46)], segments=8, mat=m["walnut"])
        lg.location = (lx, 0.0, 0.0)
        p.append(lg)
    return join_objects(p, "cc_logbasket")


def build_cc_oil_lamp() -> bpy.types.Object:
    m = cc_mats()
    return join_objects([
        revolve_profile("ccol_b", [(0.11, 0.0), (0.12, 0.14), (0.05, 0.24)], segments=14, mat=m["brass"]),
        revolve_profile("ccol_g", [(0.07, 0.24), (0.09, 0.36), (0.045, 0.52)], segments=14, mat=m["fire"]),
    ], "cc_oil_lamp")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material) -> bpy.types.Object:
    w, h, bw, dp = 1.20, 0.90, 0.068, 0.056
    hw, hh = w * 0.5, h * 0.5
    return join_objects([
        make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.010, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.010, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.010, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.010, segments=1, mat=bar_mat),
    ], asset_id)


import enrich_part2


def main() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
    mf = cc_mats
    specs = [
        ("cc_beams", build_cc_beams, "arch", (0.0, 0.0, 0.05)),
        ("cc_wainscot", build_cc_wainscot, "arch", (0.0, 0.0, 0.2)),
        ("cc_window", build_cc_window, "arch", (0.0, 0.0, 0.4)),
        ("cc_door", build_cc_door, "arch", (0.0, 0.0, 1.2)),
        ("cc_floor", build_cc_floor, "arch", (0.0, 0.0, 0.0)),
        ("cc_fireplace", build_cc_fireplace, "hero", (0.0, 0.0, 0.5)),
        ("cc_cat", build_cc_cat, "small", (0.0, 0.0, 0.1)),
        ("cc_wingback", build_cc_wingback, "furniture", (0.0, 0.0, 0.25)),
        ("cc_rocker", build_cc_rocker, "furniture", (0.0, 0.0, 0.25)),
        ("cc_bookshelf", build_cc_bookshelf, "furniture", (0.0, 0.0, 0.5)),
        ("cc_clock", build_cc_clock, "furniture", (0.0, 0.0, 0.5)),
        ("cc_tea_table", build_cc_tea_table, "furniture", (0.0, 0.0, 0.2)),
        ("cc_jugs", build_cc_jugs, "small", (0.0, 0.0, 0.1)),
        ("cc_braided_rug", build_cc_braided_rug, "furniture", (0.0, 0.0, 0.0)),
        ("cc_logbasket", build_cc_logbasket, "small", (0.0, 0.0, 0.15)),
        ("cc_oil_lamp", build_cc_oil_lamp, "small", (0.0, 0.0, 0.15)),
        ("cc_frame_1", lambda: _build_frame("cc_frame_1", mf()["honey"]), "arch", (0.0, 0.0, 0.2)),
        ("cc_frame_2", lambda: _build_frame("cc_frame_2", mf()["butter"]), "arch", (0.0, 0.0, 0.2)),
        ("cc_frame_3", lambda: _build_frame("cc_frame_3", mf()["brass"]), "arch", (0.0, 0.0, 0.2)),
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
            reference_notes=[f"Cozy Cottage B6.15 asset ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta["lod0_tris"], meta["lod0_kb"], meta["lod1_tris"], meta["lod1_kb"], meta["budget_ok"])

    enrich_part2.main()


if __name__ == "__main__":
    main()
