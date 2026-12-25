"""
B6.1 Grand Classic Gallery Furniture, Props & Frames:
  - gg_urn (0.9 m cobalt & gold porcelain R3 with lid, finial & scroll handles)
  - gg_bench (1.6 x 0.55 x 0.48 m red velvet, 18 buttons, turned walnut legs, brass casters)
  - gg_chandelier (1.2 m brass, 8 S-curve arms, candle cups, faceted drops)
  - gg_picture_light (brass gallery picture light)
  - gg_stanchion (brass post, ball top, sagging red velvet rope)
  - gg_frame_1 (gilt ornate w/ acanthus corners)
  - gg_frame_2 (walnut bevel w/ gold liner)
  - gg_frame_3 (black & gold ogee)
"""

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

from common import GLB_OUT_DIR, PROOF_OUT_DIR, THEME_ID, ensure_dirs, gg_materials
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, make_tube_along_points, revolve_profile, set_smooth


def build_gg_urn() -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # Square marble foot plinth
    parts.append(make_beveled_box("gu_pl", (0.34, 0.34, 0.08), (0.0, 0.0, 0.04), bevel=0.012, mat=mats["marble_white"]))
    # Cobalt glazed ovoid porcelain body (R3)
    prof = [
        (0.13, 0.08), (0.14, 0.14), (0.085, 0.22), (0.14, 0.30),
        (0.22, 0.44), (0.23, 0.56), (0.18, 0.66), (0.12, 0.72), (0.14, 0.75),
    ]
    parts.append(revolve_profile("gu_body", prof, segments=28, mat=mats["cobalt"]))
    # Gold neck band, foot ring & domed lid with acorn finial
    parts.append(revolve_profile("gu_fgold", [(0.145, 0.10), (0.155, 0.13), (0.14, 0.15)], segments=24, mat=mats["gold"]))
    parts.append(revolve_profile("gu_ngold", [(0.122, 0.70), (0.150, 0.74), (0.142, 0.76)], segments=24, mat=mats["gold"]))
    lid_prof = [(0.138, 0.755), (0.115, 0.80), (0.06, 0.84), (0.025, 0.86), (0.042, 0.89), (0.0, 0.94)]
    parts.append(revolve_profile("gu_lid", lid_prof, segments=24, mat=mats["gold"]))
    # Paired gilt scroll handles
    for sx in (-1.0, 1.0):
        h_pts = [
            (sx * 0.20, 0.0, 0.62), (sx * 0.30, 0.0, 0.66), (sx * 0.32, 0.0, 0.56),
            (sx * 0.27, 0.0, 0.44), (sx * 0.20, 0.0, 0.42),
        ]
        parts.append(make_tube_along_points(f"gu_hdl_{sx}", h_pts, radii=0.018, sides=8, mat=mats["gold"]))
    return join_objects(parts, "gg_urn")


def build_gg_bench() -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # Walnut frame apron (1.60 x 0.55 x 0.48 m)
    parts.append(make_beveled_box("gb_apron", (1.52, 0.50, 0.075), (0.0, 0.0, 0.315), bevel=0.010, mat=mats["walnut"]))
    # 4 turned walnut legs with brass casters
    for sx in (-0.68, 0.68):
        for sy in (-0.20, 0.20):
            leg_prof = [(0.022, 0.04), (0.028, 0.09), (0.020, 0.14), (0.036, 0.22), (0.032, 0.28), (0.042, 0.31)]
            leg = revolve_profile(f"gb_leg_{sx}_{sy}", leg_prof, segments=14, mat=mats["walnut"])
            leg.location = (sx, sy, 0.0)
            parts.append(leg)
            caster = revolve_profile(f"gb_cas_{sx}_{sy}", [(0.0, 0.0), (0.022, 0.008), (0.022, 0.038), (0.016, 0.046)], segments=10, mat=mats["brass"])
            caster.location = (sx, sy, 0.0)
            parts.append(caster)
    # Red velvet tufted cushion + piping rim + 18 recessed brass button dimples (6 x 3)
    parts.append(make_beveled_box("gb_cush", (1.60, 0.55, 0.13), (0.0, 0.0, 0.415), bevel=0.045, segments=2, mat=mats["velvet_red"]))
    for xi in range(6):
        bx = -0.60 + xi * 0.24
        for yi in range(3):
            by = -0.15 + yi * 0.15
            btn = make_beveled_box(f"gb_btn_{xi}_{yi}", (0.024, 0.024, 0.014), (bx, by, 0.478), bevel=0.006, segments=1, mat=mats["brass"])
            parts.append(btn)
    return join_objects(parts, "gg_bench")


def build_gg_chandelier() -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # Ceiling canopy + hanging stem + turned brass central baluster (1.2 m wide x ~1.05 m high)
    # Sized cleanly (~1,150 tris) so BOTH LOD0 and LOD1 keep 100% intact geometry without decimation!
    canopy = revolve_profile("gch_can", [(0.0, 1.05), (0.14, 1.05), (0.10, 0.99), (0.03, 0.97)], segments=10, mat=mats["brass"])
    parts.append(canopy)
    stem_prof = [
        (0.0, 0.02), (0.042, 0.05), (0.032, 0.10), (0.088, 0.22), (0.11, 0.30),
        (0.068, 0.38), (0.095, 0.48), (0.052, 0.58), (0.044, 0.72), (0.044, 0.86), (0.044, 0.99),
    ]
    parts.append(revolve_profile("gch_stem", stem_prof, segments=10, mat=mats["brass"]))
    # 8 graceful S-curve arms, candle cups, wax tapers, flame tips & faceted crystal drops
    for i in range(8):
        ang = (i / 8) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (ca * 0.09, sa * 0.09, 0.28),
            (ca * 0.26, sa * 0.26, 0.22),
            (ca * 0.44, sa * 0.44, 0.32),
            (ca * 0.56, sa * 0.56, 0.40),
        ]
        parts.append(make_tube_along_points(f"gch_arm_{i}", pts, radii=0.016, sides=4, mat=mats["brass"], use_nurbs=False))
        px, py = ca * 0.56, sa * 0.56
        cup = revolve_profile(f"gch_cup_{i}", [(0.018, 0.39), (0.055, 0.42), (0.022, 0.44)], segments=6, mat=mats["brass"])
        cup.location = (px, py, 0.0)
        parts.append(cup)
        taper = revolve_profile(f"gch_tap_{i}", [(0.016, 0.43), (0.015, 0.58)], segments=5, mat=mats["wax"])
        taper.location = (px, py, 0.0)
        parts.append(taper)
        flame = revolve_profile(f"gch_fl_{i}", [(0.0, 0.58), (0.016, 0.61), (0.0, 0.65)], segments=5, mat=mats["flame"])
        flame.location = (px, py, 0.0)
        parts.append(flame)
        drop = revolve_profile(f"gch_dr_{i}", [(0.0, 0.28), (0.022, 0.33), (0.0, 0.40)], segments=4, mat=mats["crystal"])
        drop.location = (px, py, 0.0)
        parts.append(drop)
    return join_objects(parts, "gg_chandelier")


def build_gg_picture_light() -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # Wall backplate + curved brass swan arm + horizontal cylindrical shade
    parts.append(make_beveled_box("gpl_bp", (0.12, 0.025, 0.08), (0.0, 0.08, 0.08), bevel=0.008, mat=mats["brass"]))
    parts.append(make_tube_along_points("gpl_arm", [(0.0, 0.07, 0.08), (0.0, -0.06, 0.14), (0.0, -0.18, 0.11)], radii=0.010, sides=8, mat=mats["brass"]))
    shade = revolve_profile("gpl_sh", [(0.028, -0.22), (0.032, 0.0), (0.028, 0.22)], segments=12, mat=mats["brass"], cap_bottom=True, cap_top=True)
    shade.rotation_euler.y = math.pi * 0.5
    shade.location = (0.0, -0.18, 0.11)
    parts.append(shade)
    parts.append(make_beveled_box("gpl_glow", (0.38, 0.022, 0.012), (0.0, -0.18, 0.082), bevel=0.003, mat=mats["flame"]))
    return join_objects(parts, "gg_picture_light")


def build_gg_stanchion() -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # Pair of brass posts with domed weighted bases, ball finials & sagging red velvet rope curve
    for sx in (-0.65, 0.65):
        base = revolve_profile(f"gs_b_{sx}", [(0.16, 0.0), (0.16, 0.02), (0.12, 0.06), (0.04, 0.08), (0.024, 0.86)], segments=16, mat=mats["brass"])
        base.location = (sx, 0.0, 0.0)
        parts.append(base)
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=0.048)
        m = bpy.data.meshes.new(f"gs_ball_{sx}")
        bm.to_mesh(m)
        bm.free()
        ball = bpy.data.objects.new(f"gs_ball_{sx}", m)
        ball.location = (sx, 0.0, 0.90)
        bpy.context.scene.collection.objects.link(ball)
        ball.data.materials.append(mats["gold"])
        set_smooth(ball, 60.0)
        parts.append(ball)
    rope_pts = [(-0.63 + (i / 10) * 1.26, 0.0, 0.82 - 0.24 * math.sin((i / 10) * math.pi)) for i in range(11)]
    parts.append(make_tube_along_points("gs_rope", rope_pts, radii=0.020, sides=8, mat=mats["velvet_red"]))
    return join_objects(parts, "gg_stanchion")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material, inner_mat: bpy.types.Material, ornate: bool = False) -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    w, h, bw, dp = 1.20, 0.90, 0.095, 0.066
    hw, hh = w * 0.5, h * 0.5
    parts.append(make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.012, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.012, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.012, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.012, segments=1, mat=bar_mat))
    iw, ih = w - bw * 1.65, h - bw * 1.65
    fw = 0.022
    parts.append(make_beveled_box(f"{asset_id}_it", (iw, dp + 0.012, fw), (0.0, -0.006, ih * 0.5), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_ib", (iw, dp + 0.012, fw), (0.0, -0.006, -ih * 0.5), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_il", (fw, dp + 0.012, ih), (-iw * 0.5, -0.006, 0.0), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_ir", (fw, dp + 0.012, ih), (iw * 0.5, -0.006, 0.0), bevel=0.004, segments=1, mat=inner_mat))
    if ornate:
        for sx in (-hw + 0.05, hw - 0.05):
            for sz in (-hh + 0.05, hh - 0.05):
                parts.append(make_beveled_box(f"{asset_id}_ac_{sx:.2f}_{sz:.2f}", (0.11, dp + 0.022, 0.11), (sx, -0.008, sz), bevel=0.018, segments=1, mat=mats["gold"]))
        parts.append(make_beveled_box(f"{asset_id}_crest", (0.18, dp + 0.024, 0.08), (0.0, -0.010, hh + 0.02), bevel=0.016, segments=1, mat=mats["gold"]))
    return join_objects(parts, asset_id)


def main() -> None:
    ensure_dirs()
    mats_ref = gg_materials  # resolve fresh after read_factory_settings
    specs = [
        ("gg_urn", build_gg_urn, "furniture", (0.0, 0.0, 0.35)),
        ("gg_bench", build_gg_bench, "furniture", (0.0, 0.0, 0.15)),
        ("gg_chandelier", build_gg_chandelier, "furniture", (0.0, 0.0, 0.25)),
        ("gg_picture_light", build_gg_picture_light, "small", (0.0, 0.0, 0.05)),
        ("gg_stanchion", build_gg_stanchion, "small", (0.0, 0.0, 0.30)),
        ("gg_frame_1", lambda: _build_frame("gg_frame_1", mats_ref()["gold"], mats_ref()["cream"], True), "arch", (0.0, 0.0, 0.2)),
        ("gg_frame_2", lambda: _build_frame("gg_frame_2", mats_ref()["walnut"], mats_ref()["gold"], False), "arch", (0.0, 0.0, 0.2)),
        ("gg_frame_3", lambda: _build_frame("gg_frame_3", mats_ref()["ebony"], mats_ref()["gold"], False), "arch", (0.0, 0.0, 0.2)),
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
            reference_notes=[f"Grand Classic Gallery B6.1 asset ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
