"""One-command build of all 13 White Cube (B6.5) assets."""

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
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from build_common import GLB_OUT_DIR, PROOF_OUT_DIR, THEME_ID, ensure_dirs, wc_materials
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, make_tube_along_points, revolve_profile, set_smooth
from phase9_lib.statues import build_sculpted_limb


def build_wc_arch_shell() -> bpy.types.Object:
    mats = wc_materials()
    parts: list[bpy.types.Object] = []
    # Minimalist steel-frame portal reveal + track light bar with 8 spot heads
    hw, dh = 1.10, 2.65
    for sx in (-1.0, 1.0):
        parts.append(make_beveled_box(f"wc_j_{sx}", (0.055, 0.34, dh), (sx * (hw + 0.028), 0.0, dh * 0.5), bevel=0.006, segments=1, mat=mats["steel_black"]))
    parts.append(make_beveled_box("wc_top", (2.31, 0.34, 0.055), (0.0, 0.0, dh + 0.028), bevel=0.006, segments=1, mat=mats["steel_black"]))
    # Recessed gallery lighting track with 4 spot heads on top bar
    parts.append(make_beveled_box("wc_trk", (2.20, 0.04, 0.04), (0.0, 0.0, dh + 0.14), bevel=0.003, segments=1, mat=mats["steel_black"]))
    for i in range(4):
        sx = -0.75 + i * 0.50
        sp = revolve_profile(f"wc_sp_{i}", [(0.025, 0.0), (0.036, 0.10)], segments=10, mat=mats["steel_black"], cap_bottom=True, cap_top=True)
        sp.rotation_euler.x = 0.55
        sp.location = (sx, -0.06, dh + 0.10)
        parts.append(sp)
    return join_objects(parts, "wc_arch_shell")


def build_wc_loop() -> bpy.types.Object:
    """HERO: 2.2 m continuous twisting white marble Mobius/ribbon loop on dark steel plinth."""
    mats = wc_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("wcl_pl", (0.94, 0.94, 0.24), (0.0, 0.0, 0.12), bevel=0.012, mat=mats["concrete"]))
    parts.append(make_beveled_box("wcl_pt", (0.86, 0.86, 0.04), (0.0, 0.0, 0.26), bevel=0.006, mat=mats["steel_black"]))
    # Continuous twisting ribbon loop (figure-8 infinity trefoil sculpture)
    pts = []
    for i in range(41):
        t = (i / 40) * math.tau
        x = math.sin(t) * 0.62
        y = math.sin(2.0 * t) * 0.24
        z = 1.24 + math.cos(t) * 0.78 + 0.14 * math.sin(3.0 * t)
        pts.append((x, y, z))
    parts.append(make_tube_along_points("wcl_rib", pts, radii=0.085, sides=12, mat=mats["marble_white"], use_nurbs=False))
    # Twin thin bronze support pins anchoring cleanly to plinth
    for sx in (-0.34, 0.34):
        parts.append(revolve_profile(f"wcl_pin_{sx}", [(0.022, 0.26), (0.018, 0.62)], segments=8, mat=mats["steel_black"]))
        parts[-1].location = (sx, 0.0, 0.0)
    return join_objects(parts, "wc_loop")


def build_wc_balance() -> bpy.types.Object:
    mats = wc_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("wcb_pl", (0.56, 0.56, 0.78), (0.0, 0.0, 0.39), bevel=0.008, mat=mats["plaster"]))
    # Poised dark bronze stacked sculptural monoliths
    parts.append(make_beveled_box("wcb_1", (0.34, 0.28, 0.24), (0.0, 0.0, 0.90), bevel=0.030, mat=mats["bronze_dark"]))
    b2 = make_beveled_box("wcb_2", (0.28, 0.24, 0.34), (0.05, -0.02, 1.18), bevel=0.035, mat=mats["bronze_dark"])
    b2.rotation_euler.z = 0.45
    b2.rotation_euler.y = -0.14
    parts.append(b2)
    b3 = make_beveled_box("wcb_3", (0.42, 0.16, 0.12), (-0.04, 0.02, 1.40), bevel=0.028, mat=mats["brass"])
    b3.rotation_euler.z = -0.35
    parts.append(b3)
    return join_objects(parts, "wc_balance")


def build_wc_stones() -> bpy.types.Object:
    mats = wc_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("wcs_base", (0.64, 0.44, 0.08), (0.0, 0.0, 0.04), bevel=0.010, mat=mats["concrete"]))
    specs = [(-0.16, 0.02, 0.18, (0.18, 0.14, 0.10), mats["stone_a"]), (0.14, -0.04, 0.16, (0.15, 0.12, 0.08), mats["stone_b"]), (0.02, 0.04, 0.26, (0.12, 0.10, 0.07), mats["stone_c"])]
    for i, (cx, cy, cz, (sx, sy, sz), m) in enumerate(specs):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=1.0)
        for v in bm.verts:
            v.co.x *= sx
            v.co.y *= sy
            v.co.z *= sz
        me = bpy.data.meshes.new(f"wcs_{i}")
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(f"wcs_{i}", me)
        o.location = (cx, cy, cz)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(m)
        set_smooth(o, 62.0)
        parts.append(o)
    return join_objects(parts, "wc_stones")


def build_wc_mobile() -> bpy.types.Object:
    mats = wc_materials()
    parts: list[bpy.types.Object] = []
    # Alexander-Calder-inspired minimalist balanced ceiling mobile
    parts.append(revolve_profile("wcm_st", [(0.0, 1.38), (0.04, 1.38), (0.012, 0.90)], segments=8, mat=mats["steel_black"]))
    parts.append(make_tube_along_points("wcm_a1", [(-0.56, 0.0, 0.88), (0.0, 0.0, 0.92), (0.58, 0.0, 0.82)], radii=0.010, sides=6, mat=mats["steel_black"]))
    parts.append(make_tube_along_points("wcm_a2", [(-0.56, 0.0, 0.88), (-0.56, 0.0, 0.56)], radii=0.008, sides=6, mat=mats["steel_black"]))
    parts.append(make_tube_along_points("wcm_a3", [(0.58, 0.0, 0.82), (0.58, 0.0, 0.44)], radii=0.008, sides=6, mat=mats["steel_black"]))
    d1 = revolve_profile("wcm_d1", [(0.0, -0.012), (0.18, 0.0), (0.0, 0.012)], segments=14, mat=mats["terracotta"])
    d1.rotation_euler.x = math.pi * 0.5
    d1.location = (-0.56, 0.0, 0.46)
    parts.append(d1)
    d2 = revolve_profile("wcm_d2", [(0.0, -0.012), (0.22, 0.0), (0.0, 0.012)], segments=14, mat=mats["steel_black"])
    d2.rotation_euler.x = math.pi * 0.5
    d2.location = (0.58, 0.0, 0.34)
    parts.append(d2)
    parts.append(make_tube_along_points("wcm_a4", [(-0.28, -0.26, 1.12), (0.0, 0.0, 1.16), (0.30, 0.24, 1.08)], radii=0.008, sides=6, mat=mats["steel_black"]))
    d3 = revolve_profile("wcm_d3", [(0.0, -0.010), (0.13, 0.0), (0.0, 0.010)], segments=12, mat=mats["brass"])
    d3.rotation_euler.x = math.pi * 0.5
    d3.location = (0.30, 0.24, 1.04)
    parts.append(d3)
    return join_objects(parts, "wc_mobile")


def build_wc_vessel() -> bpy.types.Object:
    mats = wc_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("wcv_pl", (0.42, 0.42, 0.88), (0.0, 0.0, 0.44), bevel=0.008, mat=mats["plaster"]))
    prof = [(0.11, 0.88), (0.16, 1.04), (0.15, 1.24), (0.06, 1.38), (0.08, 1.48), (0.06, 1.50)]
    parts.append(revolve_profile("wcv_v", prof, segments=22, mat=mats["ceramic"]))
    return join_objects(parts, "wc_vessel")


def build_wc_bench(variant: str = "a") -> bpy.types.Object:
    mats = wc_materials()
    parts: list[bpy.types.Object] = []
    cmat = mats["leather"] if variant == "a" else mats["steel_black"]
    parts.append(make_beveled_box(f"wcbe_f_{variant}", (1.68, 0.52, 0.045), (0.0, 0.0, 0.34), bevel=0.004, mat=mats["steel_black"]))
    for sx in (-0.78, 0.78):
        parts.append(make_beveled_box(f"wcbe_l_{variant}_{sx}", (0.045, 0.48, 0.34), (sx, 0.0, 0.17), bevel=0.004, mat=mats["steel_black"]))
    parts.append(make_beveled_box(f"wcbe_c_{variant}", (1.66, 0.50, 0.095), (0.0, 0.0, 0.41), bevel=0.024, segments=2, mat=cmat))
    return join_objects(parts, f"wc_bench_{variant}")


def build_wc_olive() -> bpy.types.Object:
    mats = wc_materials()
    parts: list[bpy.types.Object] = []
    parts.append(revolve_profile("wco_pot", [(0.24, 0.0), (0.28, 0.56), (0.24, 0.58)], segments=20, mat=mats["plaster"]))
    parts.append(build_sculpted_limb("wco_tr", [(0.0, 0.0, 0.52), (0.04, -0.02, 0.96), (-0.03, 0.03, 1.38)], [(0.045, 0.045), (0.034, 0.034), (0.024, 0.024)], segments=10, mat=mats["ash"]))
    for i, (cx, cy, cz, cr) in enumerate(((0.0, 0.0, 1.62, 0.32), (0.22, 0.10, 1.48, 0.22), (-0.22, -0.08, 1.50, 0.24), (0.06, -0.20, 1.56, 0.20))):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=cr)
        for v in bm.verts:
            v.co.z *= 0.80
        m = bpy.data.meshes.new(f"wco_lf_{i}")
        bm.to_mesh(m)
        bm.free()
        o = bpy.data.objects.new(f"wco_lf_{i}", m)
        o.location = (cx, cy, cz)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(mats["olive"])
        set_smooth(o, 50.0)
        parts.append(o)
    return join_objects(parts, "wc_olive")


def build_wc_torso() -> bpy.types.Object:
    mats = wc_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("wct_pl", (0.44, 0.44, 0.92), (0.0, 0.0, 0.46), bevel=0.008, mat=mats["concrete"]))
    parts.append(revolve_profile("wct_pin", [(0.022, 0.92), (0.022, 1.06)], segments=10, mat=mats["steel_black"]))
    # Abstract smooth museum-grade sculptural torso form (Brancusi/Arp inspired, no uncanny face)
    parts.append(build_sculpted_limb("wct_f", [(0.0, 0.0, 1.04), (0.0, -0.02, 1.24), (0.0, 0.0, 1.48), (0.0, 0.01, 1.66), (0.0, 0.0, 1.72)], [(0.11, 0.09), (0.16, 0.12), (0.13, 0.10), (0.18, 0.11), (0.05, 0.05)], segments=18, mat=mats["marble_white"]))
    return join_objects(parts, "wc_torso")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material, inner_mat: bpy.types.Material) -> bpy.types.Object:
    parts: list[bpy.types.Object] = []
    w, h, bw, dp = 1.20, 0.90, 0.036, 0.055
    hw, hh = w * 0.5, h * 0.5
    parts.append(make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.004, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.004, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.004, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.004, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_in", (w - bw * 2, dp * 0.4, h - bw * 2), (0.0, 0.01, 0.0), bevel=0.0, segments=1, mat=inner_mat))
    return join_objects(parts, asset_id)


import enrich_part2


def main() -> None:
    ensure_dirs()
    mf = wc_materials
    specs = [
        ("wc_arch_shell", build_wc_arch_shell, "arch", (0.0, 0.0, 1.3)),
        ("wc_loop", build_wc_loop, "hero", (0.0, 0.0, 0.45)),
        ("wc_balance", build_wc_balance, "furniture", (0.0, 0.0, 0.4)),
        ("wc_stones", build_wc_stones, "small", (0.0, 0.0, 0.08)),
        ("wc_mobile", build_wc_mobile, "furniture", (0.0, 0.0, 0.25)),
        ("wc_vessel", build_wc_vessel, "small", (0.0, 0.0, 0.45)),
        ("wc_bench_a", lambda: build_wc_bench("a"), "furniture", (0.0, 0.0, 0.12)),
        ("wc_bench_b", lambda: build_wc_bench("b"), "furniture", (0.0, 0.0, 0.12)),
        ("wc_olive", build_wc_olive, "furniture", (0.0, 0.0, 0.45)),
        ("wc_torso", build_wc_torso, "statue", (0.0, 0.0, 0.48)),
        ("wc_frame_1", lambda: _build_frame("wc_frame_1", mf()["steel_black"], mf()["plaster"]), "arch", (0.0, 0.0, 0.2)),
        ("wc_frame_2", lambda: _build_frame("wc_frame_2", mf()["plaster"], mf()["concrete"]), "arch", (0.0, 0.0, 0.2)),
        ("wc_frame_3", lambda: _build_frame("wc_frame_3", mf()["ash"], mf()["plaster"]), "arch", (0.0, 0.0, 0.2)),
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
            reference_notes=[f"White Cube B6.5 minimalist asset ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)

    enrich_part2.main()


if __name__ == "__main__":
    main()
