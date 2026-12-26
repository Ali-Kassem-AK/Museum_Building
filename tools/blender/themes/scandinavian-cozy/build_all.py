"""One-command build of all 19 Scandinavian Cozy (B6.8, prefix `sc_`) assets."""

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

THEME_ID = "scandinavian-cozy"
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


def sc_mats() -> dict[str, bpy.types.Material]:
    return {
        "cream": pigment("SC_CREAM", "#EEEAE2", 0.90),
        "oak": pigment("SC_OAK", "#C9A77C", 0.62),
        "sage": pigment("SC_SAGE", "#8A9A86", 0.85),
        "birch": pigment("SC_BIRCH", "#F0ECE4", 0.72),
        "tile": get_material("M_PORCELAIN"),
        "brass": get_material("M_BRASS"),
        "linen": get_material("M_LINEN"),
        "leather": get_material("M_LEATHER"),
        "foliage": get_material("M_FOLIAGE"),
        "log": get_material("M_WALNUT"),
        "glow": pigment("SC_GLOW", "#FFAA55", 0.45, 0.0, 0.85),
        "black": pigment("SC_BLACK", "#262523", 0.55),
    }


def build_sc_slatwall() -> bpy.types.Object:
    m = sc_mats()
    p = [make_beveled_box("scsw_bg", (3.0, 0.14, 3.4), (0.0, 0.05, 1.7), bevel=0.0, segments=1, mat=m["sage"])]
    for i in range(18):
        p.append(make_beveled_box(f"scsw_s_{i}", (0.08, 0.05, 3.4), (-1.40 + i * 0.165, -0.04, 1.7), bevel=0.005, segments=1, mat=m["oak"]))
    return join_objects(p, "sc_slatwall")


def build_sc_beams() -> bpy.types.Object:
    m = sc_mats()
    p = [make_beveled_box("scbm_bg", (3.0, 3.0, 0.08), (0.0, 0.0, 0.16), bevel=0.0, segments=1, mat=m["cream"])]
    for sx in (-1.0, 0.0, 1.0):
        p.append(make_beveled_box(f"scbm_b_{sx}", (0.16, 3.0, 0.16), (sx, 0.0, 0.08), bevel=0.008, segments=1, mat=m["oak"]))
    return join_objects(p, "sc_beams")


def build_sc_window() -> bpy.types.Object:
    m = sc_mats()
    p = [
        make_beveled_box("scw_f", (1.60, 0.24, 1.80), (0.0, 0.0, 1.50), bevel=0.010, segments=1, mat=m["oak"]),
        make_beveled_box("scw_g", (1.38, 0.26, 1.58), (0.0, 0.0, 1.50), bevel=0.0, segments=1, mat=m["birch"]),
        make_beveled_box("scw_mx", (1.40, 0.28, 0.05), (0.0, 0.0, 1.50), bevel=0.004, segments=1, mat=m["oak"]),
        make_beveled_box("scw_my", (0.05, 0.28, 1.60), (0.0, 0.0, 1.50), bevel=0.004, segments=1, mat=m["oak"]),
    ]
    return join_objects(p, "sc_window")


def build_sc_floor() -> bpy.types.Object:
    m = sc_mats()
    p = [make_beveled_box("scfl_b", (3.0, 3.0, 0.06), (0.0, 0.0, 0.03), bevel=0.0, segments=1, mat=m["oak"])]
    for i in range(6):
        p.append(make_beveled_box(f"scfl_p_{i}", (2.98, 0.46, 0.015), (0.0, -1.25 + i * 0.50, 0.065), bevel=0.005, segments=1, mat=m["oak"]))
    return join_objects(p, "sc_floor")


def build_sc_door() -> bpy.types.Object:
    m = sc_mats()
    hw, dh = 1.08, 2.55
    p = []
    for sx in (-1.0, 1.0):
        p.append(make_beveled_box(f"scd_j_{sx}", (0.14, 0.34, dh), (sx * (hw + 0.07), 0.0, dh * 0.5), bevel=0.010, segments=1, mat=m["oak"]))
    p.append(make_beveled_box("scd_t", (2.44, 0.34, 0.16), (0.0, 0.0, dh + 0.08), bevel=0.010, segments=1, mat=m["oak"]))
    return join_objects(p, "sc_door")


def build_sc_stove() -> bpy.types.Object:
    """HERO: 2.4 m tall round Scandinavian tiled kakelugn stove with brass door, stacked logs & warm glow."""
    m = sc_mats()
    p = [
        revolve_profile("scs_base", [(0.48, 0.0), (0.48, 0.14), (0.42, 0.22)], segments=20, mat=m["tile"]),
        revolve_profile("scs_body", [(0.40, 0.22), (0.40, 1.48), (0.44, 1.56), (0.36, 1.66), (0.36, 2.18), (0.44, 2.28), (0.34, 2.40)], segments=22, mat=m["tile"]),
        make_beveled_box("scs_br1", (0.36, 0.14, 0.32), (0.0, -0.36, 0.86), bevel=0.012, mat=m["brass"]),
        make_beveled_box("scs_glw", (0.24, 0.16, 0.20), (0.0, -0.36, 0.86), bevel=0.008, mat=m["glow"]),
        revolve_profile("scs_crn", [(0.40, 2.24), (0.47, 2.28), (0.45, 2.34)], segments=22, mat=m["sage"]),
    ]
    for lx in (-0.12, 0.0, 0.12):
        lg = revolve_profile(f"scs_lg_{lx}", [(0.045, -0.14), (0.045, 0.14)], segments=8, mat=m["log"], cap_bottom=True, cap_top=True)
        lg.rotation_euler.x = math.pi * 0.5
        lg.location = (lx, -0.32, 0.42)
        p.append(lg)
    return join_objects(p, "sc_stove")


def build_sc_bird() -> bpy.types.Object:
    m = sc_mats()
    p = [
        make_beveled_box("scb_pl", (0.34, 0.34, 0.52), (0.0, 0.0, 0.26), bevel=0.010, mat=m["oak"]),
        # Solid brass mounting post connecting carved Scandinavian shorebird directly to oak plinth (ZERO floating!)
        revolve_profile("scb_pin", [(0.016, 0.51), (0.014, 0.72)], segments=8, mat=m["brass"]),
        build_sculpted_limb(
            "scb_b",
            [(0.0, 0.18, 0.67), (0.0, 0.06, 0.71), (0.0, -0.06, 0.75), (0.0, -0.14, 0.80)],
            [(0.022, 0.020), (0.072, 0.064), (0.076, 0.068), (0.044, 0.044)],
            segments=12,
            mat=m["black"],
        ),
        make_tube_along_points("scb_bk", [(0.0, -0.12, 0.80), (0.0, -0.24, 0.79)], radii=[0.016, 0.004], sides=6, mat=m["oak"]),
    ]
    return join_objects(p, "sc_bird")


def build_sc_lounge() -> bpy.types.Object:
    m = sc_mats()
    p = [
        make_beveled_box("scl_s", (0.68, 0.64, 0.12), (0.0, 0.0, 0.38), bevel=0.028, mat=m["linen"]),
        make_beveled_box("scl_b", (0.66, 0.12, 0.56), (0.0, 0.26, 0.66), bevel=0.028, mat=m["linen"]),
    ]
    for sx in (-0.32, 0.32):
        for sy in (-0.26, 0.26):
            p.append(revolve_profile(f"scl_l_{sx}_{sy}", [(0.024, 0.0), (0.032, 0.34)], segments=8, mat=m["oak"]))
            p[-1].location = (sx, sy, 0.0)
    return join_objects(p, "sc_lounge")


def build_sc_bench() -> bpy.types.Object:
    m = sc_mats()
    p = [make_beveled_box("scbe_s", (1.60, 0.44, 0.065), (0.0, 0.0, 0.44), bevel=0.018, mat=m["oak"])]
    for sx in (-0.64, 0.64):
        for sy in (-0.15, 0.15):
            p.append(revolve_profile(f"scbe_l_{sx}_{sy}", [(0.022, 0.0), (0.032, 0.42)], segments=8, mat=m["oak"]))
            p[-1].location = (sx, sy, 0.0)
    return join_objects(p, "sc_bench")


def build_sc_rug() -> bpy.types.Object:
    m = sc_mats()
    return join_objects([
        make_beveled_box("scrg_b", (2.2, 1.5, 0.018), (0.0, 0.0, 0.009), bevel=0.005, segments=1, mat=m["linen"]),
        make_beveled_box("scrg_s", (1.9, 1.2, 0.022), (0.0, 0.0, 0.011), bevel=0.004, segments=1, mat=m["sage"]),
    ], "sc_rug")


def build_sc_lamp() -> bpy.types.Object:
    m = sc_mats()
    return join_objects([
        revolve_profile("sclamp_b", [(0.18, 0.0), (0.16, 0.04), (0.02, 1.38)], segments=12, mat=m["oak"]),
        revolve_profile("sclamp_s", [(0.18, 1.22), (0.12, 1.50), (0.10, 1.50), (0.16, 1.22)], segments=16, mat=m["linen"]),
    ], "sc_lamp")


def build_sc_paper_pendant() -> bpy.types.Object:
    m = sc_mats()
    return join_objects([
        revolve_profile("scpp_c", [(0.010, 0.48), (0.010, 0.96)], segments=6, mat=m["black"]),
        revolve_profile("scpp_s", [(0.14, 0.06), (0.34, 0.24), (0.28, 0.40), (0.12, 0.48)], segments=18, mat=m["cream"]),
    ], "sc_paper_pendant")


def build_sc_shelf() -> bpy.types.Object:
    m = sc_mats()
    p = []
    for sx in (-0.48, 0.48):
        p.append(make_beveled_box(f"scsh_v_{sx}", (0.04, 0.30, 1.72), (sx, 0.0, 0.86), bevel=0.006, segments=1, mat=m["oak"]))
    for sz in (0.16, 0.60, 1.04, 1.48):
        p.append(make_beveled_box(f"scsh_h_{sz:.2f}", (0.96, 0.30, 0.036), (0.0, 0.0, sz), bevel=0.006, segments=1, mat=m["oak"]))
    for i, bx in enumerate((-0.28, -0.18, -0.10, 0.14, 0.24)):
        p.append(make_beveled_box(f"scsh_bk_{i}", (0.055, 0.18, 0.24 + (i % 2) * 0.06), (bx, 0.0, 0.74), bevel=0.004, segments=1, mat=m["sage"] if i % 2 else m["linen"]))
    v = revolve_profile("scsh_vs", [(0.06, 1.06), (0.09, 1.18), (0.05, 1.32)], segments=12, mat=m["tile"])
    v.location = (0.02, 0.0, 0.0)
    p.append(v)
    return join_objects(p, "sc_shelf")


def build_sc_birch() -> bpy.types.Object:
    m = sc_mats()
    p = [revolve_profile("scbi_pot", [(0.14, 0.0), (0.18, 0.40), (0.16, 0.42)], segments=14, mat=m["sage"])]
    for idx, (sx, h) in enumerate(((-0.05, 1.68), (0.04, 1.84), (0.01, 1.52))):
        p.append(build_sculpted_limb(f"scbi_t_{sx}", [(sx, 0.0, 0.36), (sx * 1.6, 0.03, h * 0.55), (sx * 2.2, -0.02, h)], [(0.026, 0.026), (0.020, 0.020), (0.012, 0.012)], segments=8, mat=m["birch"]))
        # Delicate side twigs & light airy birch leaf tufts
        for ti, (side, frac) in enumerate(((-1.0, 0.72), (1.0, 0.84))):
            tx = sx * 2.0 + side * 0.14
            tz = h * frac + 0.10
            p.append(make_tube_along_points(f"scbi_br_{idx}_{ti}", [(sx * 1.8, 0.0, h * frac), (tx, side * 0.06, tz)], radii=0.008, sides=5, mat=m["birch"]))
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.11 + (idx % 2) * 0.03)
            for v in bm.verts:
                v.co.z *= 0.65
            me = bpy.data.meshes.new(f"scbi_lf_{idx}_{ti}")
            bm.to_mesh(me)
            bm.free()
            o = bpy.data.objects.new(f"scbi_lf_{idx}_{ti}", me)
            o.location = (tx, side * 0.06, tz + 0.02)
            bpy.context.scene.collection.objects.link(o)
            o.data.materials.append(m["sage"])
            set_smooth(o, 50.0)
            p.append(o)
    return join_objects(p, "sc_birch")


def build_sc_throw() -> bpy.types.Object:
    m = sc_mats()
    return join_objects([make_beveled_box("scth", (0.64, 0.42, 0.10), (0.0, 0.0, 0.05), bevel=0.032, mat=m["sage"])], "sc_throw")


def build_sc_figtree() -> bpy.types.Object:
    m = sc_mats()
    p = [
        revolve_profile("scft_pot", [(0.18, 0.0), (0.24, 0.44), (0.22, 0.46)], segments=16, mat=m["cream"]),
        build_sculpted_limb("scft_tr", [(0.0, 0.0, 0.40), (0.04, 0.0, 0.92), (-0.02, 0.02, 1.38)], [(0.040, 0.040), (0.030, 0.030), (0.022, 0.022)], segments=8, mat=m["oak"]),
    ]
    for i, (cx, cy, cz, cr) in enumerate(((0.0, 0.0, 1.58, 0.30), (0.20, 0.12, 1.44, 0.22), (-0.20, -0.08, 1.48, 0.24))):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=cr)
        me = bpy.data.meshes.new(f"scft_c_{i}")
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(f"scft_c_{i}", me)
        o.location = (cx, cy, cz)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(m["foliage"])
        set_smooth(o, 50.0)
        p.append(o)
    return join_objects(p, "sc_figtree")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material) -> bpy.types.Object:
    w, h, bw, dp = 1.20, 0.90, 0.046, 0.052
    hw, hh = w * 0.5, h * 0.5
    return join_objects([
        make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.006, segments=1, mat=bar_mat),
    ], asset_id)


import enrich_part2


def main() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
    mf = sc_mats
    specs = [
        ("sc_slatwall", build_sc_slatwall, "arch", False, (0.0, 0.0, 0.4)),
        ("sc_beams", build_sc_beams, "arch", True, (0.0, 0.0, 0.05)),
        ("sc_window", build_sc_window, "arch", False, (0.0, 0.0, 0.4)),
        ("sc_floor", build_sc_floor, "arch", False, (0.0, 0.0, 0.0)),
        ("sc_door", build_sc_door, "arch", False, (0.0, 0.0, 1.2)),
        ("sc_stove", build_sc_stove, "hero", False, (0.0, 0.0, 0.7)),
        ("sc_bird", build_sc_bird, "small", False, (0.0, 0.0, 0.25)),
        ("sc_lounge", build_sc_lounge, "furniture", False, (0.0, 0.0, 0.2)),
        ("sc_bench", build_sc_bench, "furniture", False, (0.0, 0.0, 0.12)),
        ("sc_rug", build_sc_rug, "furniture", False, (0.0, 0.0, 0.0)),
        ("sc_lamp", build_sc_lamp, "small", False, (0.0, 0.0, 0.45)),
        ("sc_paper_pendant", build_sc_paper_pendant, "small", False, (0.0, 0.0, 0.15)),
        ("sc_shelf", build_sc_shelf, "furniture", False, (0.0, 0.0, 0.5)),
        ("sc_birch", build_sc_birch, "furniture", False, (0.0, 0.0, 0.45)),
        ("sc_throw", build_sc_throw, "small", False, (0.0, 0.0, 0.05)),
        ("sc_figtree", build_sc_figtree, "furniture", False, (0.0, 0.0, 0.45)),
        ("sc_frame_1", lambda: _build_frame("sc_frame_1", mf()["oak"]), "arch", False, (0.0, 0.0, 0.2)),
        ("sc_frame_2", lambda: _build_frame("sc_frame_2", mf()["cream"]), "arch", False, (0.0, 0.0, 0.2)),
        ("sc_frame_3", lambda: _build_frame("sc_frame_3", mf()["black"]), "arch", False, (0.0, 0.0, 0.2)),
    ]
    for aid, fn, cls, flip, coff in specs:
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
            proof_flip_x_180=flip,
            reference_notes=[f"Scandinavian Cozy B6.8 asset ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)

    enrich_part2.main()


if __name__ == "__main__":
    main()
