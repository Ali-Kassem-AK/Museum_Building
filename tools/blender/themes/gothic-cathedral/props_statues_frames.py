"""
B6.4 Gothic Cathedral Hero, Griffins, Furniture, Props & Frames (NO religious figures):
  - go_rose (HERO: 3.2 m rose window sculpture, 12 petals, 2 tracery rings, stone bars, emissive blue/ruby/gold glass)
  - go_griffin_l / go_griffin_r (stone griffins 1.2 m, layered wings, talons, plinth)
  - go_chandelier (1.6 m iron ring, 16 candles, 4 chains)
  - go_candle_stand (wrought iron candle stand)
  - go_pew (oak pew w/ poppy-head ends)
  - go_lectern (oak lectern w/ open blank book)
  - go_capital_fragment (carved stone capital fragment)
  - go_iron_gate (scrollwork wrought iron gate panel)
  - go_frame_1..3 (dark oak pointed crest, wrought iron, pale stone quatrefoil)
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import bpy

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[3]
if str(REPO_ROOT / "tools" / "blender") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from common import GLB_OUT_DIR, PROOF_OUT_DIR, THEME_ID, ensure_dirs, go_materials, make_extruded_xz
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, make_tube_along_points, revolve_profile
from phase9_lib.statues import build_sculpted_limb


def build_go_rose() -> bpy.types.Object:
    """HERO: 3.2 m freestanding Gothic Rose Window medallion with 12 stone petal tracery & emissive blue/ruby/gold glass."""
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    cz = 1.85
    # Low stone saddle base so rose stands majestically in entry gallery
    parts.append(make_beveled_box("gor_base", (2.2, 0.56, 0.24), (0.0, 0.0, 0.12), bevel=0.020, mat=mats["stone_deep"]))
    for sx in (-0.85, 0.85):
        parts.append(make_beveled_box(f"gor_sup_{sx}", (0.26, 0.36, 0.72), (sx, 0.0, 0.48), bevel=0.016, mat=mats["stone_pale"]))
    # Outer stone frame ring (diameter 3.2 m -> r = 1.60 m) + inner tracery ring (r = 0.86 m) + hub
    for rad, thick, mat in ((1.52, 0.11, mats["stone_pale"]), (0.86, 0.065, mats["stone_deep"]), (0.30, 0.05, mats["stone_pale"])):
        pts = [(math.cos(a) * rad, 0.0, cz + math.sin(a) * rad) for a in (k * math.tau / 28 for k in range(29))]
        parts.append(make_tube_along_points(f"gor_ring_{rad:.2f}", pts, radii=thick, sides=8, mat=mat, use_nurbs=False))
    # 12 radial stone mullions + 12 alternating ruby/blue emissive stained-glass petals
    petal_mats = [mats["glass_blue"], mats["glass_ruby"]]
    for i in range(12):
        ang = (i / 12) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(make_tube_along_points(f"gor_sp_{i}", [(ca * 0.30, 0.0, cz + sa * 0.30), (ca * 1.48, 0.0, cz + sa * 1.48)], radii=0.036, sides=6, mat=mats["stone_deep"]))
        pang = ang + math.pi / 12
        pca, psa = math.cos(pang), math.sin(pang)
        # Outer stained glass petal
        p1 = revolve_profile(f"gor_p1_{i}", [(0.0, -0.025), (0.24, 0.0), (0.0, 0.025)], segments=10, mat=petal_mats[i % 2])
        p1.rotation_euler.x = math.pi * 0.5
        p1.location = (pca * 1.18, 0.0, cz + psa * 1.18)
        parts.append(p1)
        # Inner stained glass lancet
        p2 = revolve_profile(f"gor_p2_{i}", [(0.0, -0.025), (0.12, 0.0), (0.0, 0.025)], segments=8, mat=mats["glass_gold"] if i % 3 == 0 else petal_mats[(i + 1) % 2])
        p2.rotation_euler.x = math.pi * 0.5
        p2.location = (pca * 0.58, 0.0, cz + psa * 0.58)
        parts.append(p2)
    hub = revolve_profile("gor_hub", [(0.0, -0.03), (0.26, 0.0), (0.0, 0.03)], segments=16, mat=mats["glass_gold"])
    hub.rotation_euler.x = math.pi * 0.5
    hub.location = (0.0, 0.0, cz)
    parts.append(hub)
    return join_objects(parts, "go_rose")


def build_go_griffin(side: str = "l") -> bpy.types.Object:
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    # Seated heraldic stone griffin (1.2 m) on moulded plinth: continuous spine/haunches, eagle head/beak, swept tapered wings
    parts.append(make_beveled_box(f"gg_pl_{side}", (0.58, 0.94, 0.14), (0.0, 0.0, 0.07), bevel=0.016, mat=mats["stone_deep"]))
    parts.append(make_beveled_box(f"gg_pt_{side}", (0.52, 0.88, 0.04), (0.0, 0.0, 0.16), bevel=0.010, mat=mats["stone_pale"]))
    # Continuous seated lion-body spine flowing seamlessly up through chest & neck into skull
    parts.append(build_sculpted_limb(
        f"gg_b_{side}",
        [(0.0, 0.28, 0.26), (0.0, 0.14, 0.34), (0.0, -0.02, 0.48), (0.0, -0.14, 0.66), (0.0, -0.18, 0.84), (0.0, -0.20, 0.98)],
        [(0.14, 0.11), (0.19, 0.16), (0.17, 0.15), (0.195, 0.18), (0.13, 0.13), (0.105, 0.105)],
        segments=14,
        mat=mats["stone_pale"],
    ))
    # Sculpted eagle cranium, hooked stone beak & swept crest plumes
    parts.append(make_beveled_box(f"gg_hd_{side}", (0.17, 0.22, 0.17), (0.0, -0.24, 1.00), bevel=0.055, segments=2, mat=mats["stone_pale"]))
    parts.append(make_tube_along_points(
        f"gg_bk_{side}",
        [(0.0, -0.32, 1.00), (0.0, -0.40, 0.97), (0.0, -0.43, 0.90)],
        radii=[0.048, 0.030, 0.010],
        sides=8,
        mat=mats["stone_deep"],
    ))
    for sx in (-1.0, 1.0):
        # Swept crest ears/plumes
        parts.append(make_tube_along_points(f"gg_er_{side}_{sx}", [(sx * 0.06, -0.20, 1.05), (sx * 0.09, -0.11, 1.15)], radii=[0.026, 0.008], sides=6, mat=mats["stone_deep"]))
        # Seated hind haunches + tucked paws + front legs + talons
        parts.append(build_sculpted_limb(f"gg_hh_{side}_{sx}", [(sx * 0.14, 0.22, 0.34), (sx * 0.17, 0.14, 0.24), (sx * 0.16, 0.00, 0.19)], [(0.08, 0.09), (0.068, 0.065), (0.056, 0.036)], segments=10, mat=mats["stone_deep"]))
        parts.append(build_sculpted_limb(f"gg_leg_{side}_{sx}", [(sx * 0.14, -0.10, 0.58), (sx * 0.14, -0.18, 0.34), (sx * 0.14, -0.26, 0.20)], [(0.068, 0.064), (0.048, 0.046), (0.058, 0.038)], segments=10, mat=mats["stone_deep"]))
        # Layered swept feathered stone wings (5 gracefully arching tapered pinion plumes!)
        for fi in range(5):
            t = fi / 4.0
            pts = [
                (sx * 0.14, -0.06 + t * 0.06, 0.68 - t * 0.06),
                (sx * (0.24 + (1.0 - t) * 0.04), 0.14 + t * 0.06, 0.94 - t * 0.14),
                (sx * (0.26 + (1.0 - t) * 0.04), 0.32 - t * 0.02, 1.12 - t * 0.22),
            ]
            parts.append(make_tube_along_points(
                f"gg_wf_{side}_{sx}_{fi}",
                pts,
                radii=[0.048, 0.042, 0.016],
                sides=6,
                mat=mats["stone_pale"] if fi % 2 == 0 else mats["stone_deep"],
            ))
    # Curled lion tail wrapping right flank
    sgn = 1.0 if side == "l" else -1.0
    parts.append(make_tube_along_points(f"gg_tl_{side}", [(0.0, 0.29, 0.24), (sgn * 0.18, 0.36, 0.22), (sgn * 0.22, 0.18, 0.22)], radii=[0.026, 0.020, 0.030], sides=6, mat=mats["stone_deep"]))
    return join_objects(parts, f"go_griffin_{side}")


def build_go_chandelier() -> bpy.types.Object:
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    # 1.6 m wrought iron wheel ring, 16 candles, 4 suspension chains
    pts = [(math.cos(a) * 0.78, math.sin(a) * 0.78, 0.16) for a in (k * math.tau / 24 for k in range(25))]
    parts.append(make_tube_along_points("goch_ring", pts, radii=0.036, sides=8, mat=mats["iron"], use_nurbs=False))
    parts.append(revolve_profile("goch_hub", [(0.0, 1.10), (0.14, 1.10), (0.06, 1.02)], segments=12, mat=mats["iron"]))
    for i in range(4):
        ang = (i / 4) * math.tau + 0.4
        parts.append(make_tube_along_points(f"goch_ch_{i}", [(math.cos(ang) * 0.76, math.sin(ang) * 0.76, 0.18), (math.cos(ang) * 0.08, math.sin(ang) * 0.08, 1.04)], radii=0.014, sides=6, mat=mats["iron"]))
    for i in range(12):
        ang = (i / 12) * math.tau
        px, py = math.cos(ang) * 0.78, math.sin(ang) * 0.78
        t = revolve_profile(f"goch_t_{i}", [(0.018, 0.19), (0.016, 0.36)], segments=6, mat=mats["wax"])
        t.location = (px, py, 0.0)
        parts.append(t)
        fl = revolve_profile(f"goch_f_{i}", [(0.0, 0.36), (0.020, 0.41), (0.0, 0.46)], segments=6, mat=mats["flame"])
        fl.location = (px, py, 0.0)
        parts.append(fl)
    return join_objects(parts, "go_chandelier")


def build_go_candle_stand() -> bpy.types.Object:
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    for i in range(3):
        ang = (i / 3) * math.tau
        parts.append(make_tube_along_points(f"gocs_l_{i}", [(math.cos(ang) * 0.24, math.sin(ang) * 0.24, 0.02), (0.0, 0.0, 0.22)], radii=0.018, sides=6, mat=mats["iron"]))
    parts.append(revolve_profile("gocs_st", [(0.024, 0.16), (0.020, 1.18), (0.14, 1.24), (0.08, 1.26)], segments=12, mat=mats["iron"]))
    parts.append(revolve_profile("gocs_c", [(0.04, 1.26), (0.038, 1.48)], segments=10, mat=mats["wax"]))
    parts.append(revolve_profile("gocs_f", [(0.0, 1.48), (0.028, 1.54), (0.0, 1.62)], segments=8, mat=mats["flame"]))
    return join_objects(parts, "go_candle_stand")


def build_go_pew() -> bpy.types.Object:
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("gopw_seat", (1.60, 0.46, 0.055), (0.0, 0.0, 0.45), bevel=0.010, mat=mats["oak"]))
    parts.append(make_beveled_box("gopw_back", (1.60, 0.055, 0.50), (0.0, 0.21, 0.72), bevel=0.010, mat=mats["walnut"]))
    for sx in (-0.82, 0.82):
        parts.append(make_beveled_box(f"gopw_end_{sx}", (0.075, 0.52, 0.96), (sx, 0.02, 0.48), bevel=0.014, mat=mats["walnut"]))
        parts.append(revolve_profile(f"gopw_ph_{sx}", [(0.04, 0.96), (0.075, 1.06), (0.02, 1.16), (0.0, 1.20)], segments=10, mat=mats["oak"]))
        parts[-1].location = (sx, 0.02, 0.0)
    return join_objects(parts, "go_pew")


def build_go_lectern() -> bpy.types.Object:
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("golc_b", (0.48, 0.48, 0.12), (0.0, 0.0, 0.06), bevel=0.014, mat=mats["walnut"]))
    parts.append(revolve_profile("golc_s", [(0.10, 0.12), (0.065, 0.56), (0.09, 0.98), (0.14, 1.08)], segments=12, mat=mats["walnut"]))
    desk = make_beveled_box("golc_d", (0.58, 0.42, 0.045), (0.0, 0.0, 1.14), bevel=0.008, mat=mats["oak"])
    desk.rotation_euler.x = -0.36
    parts.append(desk)
    # Open blank manuscript book
    for sx in (-0.12, 0.12):
        pg = make_beveled_box(f"golc_pg_{sx}", (0.22, 0.30, 0.03), (sx, -0.01, 1.18), bevel=0.004, mat=mats["linen"])
        pg.rotation_euler.x = -0.36
        parts.append(pg)
    return join_objects(parts, "go_lectern")


def build_go_capital_fragment() -> bpy.types.Object:
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("gocf_pl", (0.44, 0.44, 0.14), (0.0, 0.0, 0.07), bevel=0.014, mat=mats["stone_deep"]))
    parts.append(revolve_profile("gocf_c", [(0.14, 0.14), (0.22, 0.38), (0.24, 0.48)], segments=14, mat=mats["stone_pale"]))
    parts.append(make_beveled_box("gocf_ab", (0.48, 0.48, 0.10), (0.0, 0.0, 0.52), bevel=0.014, mat=mats["stone_pale"]))
    return join_objects(parts, "go_capital_fragment")


def build_go_iron_gate() -> bpy.types.Object:
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("goig_b", (1.60, 0.06, 0.08), (0.0, 0.0, 0.04), bevel=0.006, mat=mats["iron"]))
    parts.append(make_beveled_box("goig_t", (1.60, 0.06, 0.08), (0.0, 0.0, 1.65), bevel=0.006, mat=mats["iron"]))
    for i in range(9):
        bx = -0.76 + i * 0.19
        parts.append(revolve_profile(f"goig_v_{i}", [(0.018, 0.08), (0.018, 1.65), (0.036, 1.76), (0.0, 1.84)], segments=6, mat=mats["iron"]))
        parts[-1].location = (bx, 0.0, 0.0)
    return join_objects(parts, "go_iron_gate")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material, inner_mat: bpy.types.Material, crest: bool = False) -> bpy.types.Object:
    parts: list[bpy.types.Object] = []
    w, h, bw, dp = 1.20, 0.90, 0.088, 0.064
    hw, hh = w * 0.5, h * 0.5
    parts.append(make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.010, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.010, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.010, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.010, segments=1, mat=bar_mat))
    iw, ih = w - bw * 1.65, h - bw * 1.65
    fw = 0.020
    parts.append(make_beveled_box(f"{asset_id}_it", (iw, dp + 0.010, fw), (0.0, -0.005, ih * 0.5), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_ib", (iw, dp + 0.010, fw), (0.0, -0.005, -ih * 0.5), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_il", (fw, dp + 0.010, ih), (-iw * 0.5, -0.005, 0.0), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_ir", (fw, dp + 0.010, ih), (iw * 0.5, -0.005, 0.0), bevel=0.004, segments=1, mat=inner_mat))
    if crest:
        parts.append(make_extruded_xz(f"{asset_id}_cr", [(-0.28, 0.0), (0.28, 0.0), (0.0, 0.24)], dp + 0.016, (0.0, -0.008, hh), mat=bar_mat, bevel=0.008))
    return join_objects(parts, asset_id)


def main() -> None:
    ensure_dirs()
    mf = go_materials
    specs = [
        ("go_rose", build_go_rose, "hero", (0.0, 0.0, 0.5)),
        ("go_griffin_l", lambda: build_go_griffin("l"), "statue", (0.0, -0.08, 0.25)),
        ("go_griffin_r", lambda: build_go_griffin("r"), "statue", (0.0, -0.08, 0.25)),
        ("go_chandelier", build_go_chandelier, "furniture", (0.0, 0.0, 0.25)),
        ("go_candle_stand", build_go_candle_stand, "furniture", (0.0, 0.0, 0.55)),
        ("go_pew", build_go_pew, "furniture", (0.0, 0.0, 0.2)),
        ("go_lectern", build_go_lectern, "furniture", (0.0, 0.0, 0.4)),
        ("go_capital_fragment", build_go_capital_fragment, "small", (0.0, 0.0, 0.15)),
        ("go_iron_gate", build_go_iron_gate, "furniture", (0.0, 0.0, 0.4)),
        ("go_frame_1", lambda: _build_frame("go_frame_1", mf()["walnut"], mf()["oak"], True), "arch", (0.0, 0.0, 0.2)),
        ("go_frame_2", lambda: _build_frame("go_frame_2", mf()["iron"], mf()["stone_pale"], False), "arch", (0.0, 0.0, 0.2)),
        ("go_frame_3", lambda: _build_frame("go_frame_3", mf()["stone_pale"], mf()["stone_deep"], False), "arch", (0.0, 0.0, 0.2)),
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
            reference_notes=[f"Gothic Cathedral B6.4 asset ({aid}); no religious figures."],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
