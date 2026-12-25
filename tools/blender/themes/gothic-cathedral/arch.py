"""
B6.4 Gothic Cathedral Architecture Modules:
`go_pier` (core + 8 attached shafts, moulded base, foliage capital),
`go_vault` (quadripartite ribs, carved bosses, stone webbing),
`go_lancet` (paired pointed doorway/window frame w/ trefoil tracery & abstract leaded glass),
`go_floor` (varied flagstones w/ mortar + inlaid stone circle maze).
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


def build_go_pier() -> bpy.types.Object:
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    # Compound Gothic pier (5.4 m tall): stepped octagonal plinth + core + 8 attached slender shafts + foliage capital
    parts.append(make_beveled_box("gop_pb", (0.94, 0.94, 0.34), (0.0, 0.0, 0.17), bevel=0.020, segments=1, mat=mats["stone_deep"]))
    parts.append(revolve_profile("gop_core", [(0.26, 0.34), (0.24, 4.78)], segments=12, mat=mats["stone_pale"]))
    for i in range(8):
        ang = (i / 8) * math.tau
        rad = 0.25 if i % 2 == 0 else 0.29
        sr = 0.075 if i % 2 == 0 else 0.055
        sh = revolve_profile(f"gop_s_{i}", [(sr * 1.3, 0.34), (sr, 0.56), (sr, 4.68), (sr * 1.35, 4.86)], segments=10, mat=mats["stone_deep"] if i % 2 else mats["stone_pale"])
        sh.location = (math.cos(ang) * rad, math.sin(ang) * rad, 0.0)
        parts.append(sh)
    # Moulded neck band + flared foliage capital + octagonal abacus
    parts.append(revolve_profile("gop_neck", [(0.34, 4.68), (0.40, 4.76), (0.34, 4.84)], segments=16, mat=mats["stone_deep"]))
    parts.append(revolve_profile("gop_cap", [(0.32, 4.84), (0.42, 5.02), (0.50, 5.18)], segments=16, mat=mats["stone_pale"]))
    for i in range(8):
        ang = (i / 8) * math.tau
        lf = make_beveled_box(f"gop_lf_{i}", (0.12, 0.06, 0.24), (math.cos(ang) * 0.42, math.sin(ang) * 0.42, 5.02), bevel=0.016, segments=1, mat=mats["stone_deep"])
        lf.rotation_euler.z = ang + math.pi * 0.5
        parts.append(lf)
    parts.append(make_beveled_box("gop_ab", (0.98, 0.98, 0.22), (0.0, 0.0, 5.29), bevel=0.020, segments=1, mat=mats["stone_pale"]))
    return join_objects(parts, "go_pier")


def build_go_vault() -> bpy.types.Object:
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    # Quadripartite vault webbing + diagonal & transverse swept stone ribs + central boss
    parts.append(make_beveled_box("gov_web", (3.0, 3.0, 0.12), (0.0, 0.0, 0.34), bevel=0.0, segments=1, mat=mats["stone_pale"]))
    for sx in (-1.0, 1.0):
        pts = [(sx * -1.42, -1.42, 0.0), (sx * -0.7, -0.7, 0.24), (0.0, 0.0, 0.30), (sx * 0.7, 0.7, 0.24), (sx * 1.42, 1.42, 0.0)]
        parts.append(make_tube_along_points(f"gov_diag_{sx}", pts, radii=0.075, sides=6, mat=mats["stone_deep"]))
    for sy in (-1.42, 1.42):
        parts.append(make_beveled_box(f"gov_tr_{sy}", (3.0, 0.18, 0.20), (0.0, sy, 0.10), bevel=0.012, segments=1, mat=mats["stone_deep"]))
    for sx in (-1.42, 1.42):
        parts.append(make_beveled_box(f"gov_sd_{sx}", (0.18, 3.0, 0.20), (sx, 0.0, 0.10), bevel=0.012, segments=1, mat=mats["stone_deep"]))
    parts.append(revolve_profile("gov_boss", [(0.0, 0.18), (0.18, 0.24), (0.14, 0.34)], segments=12, mat=mats["glass_gold"]))
    return join_objects(parts, "go_vault")


def build_go_lancet() -> bpy.types.Object:
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    # Pointed Gothic doorway arch surround (2.2 m clear opening) w/ stepped shafts & abstract stained lancet crown
    hw, dh = 1.10, 2.35
    for sx in (-1.0, 1.0):
        parts.append(make_beveled_box(f"gol_j_{sx}", (0.28, 0.44, dh), (sx * (hw + 0.14), 0.0, dh * 0.5), bevel=0.014, segments=1, mat=mats["stone_pale"]))
        parts.append(make_beveled_box(f"gol_s_{sx}", (0.12, 0.50, dh), (sx * (hw + 0.05), 0.0, dh * 0.5), bevel=0.016, segments=1, mat=mats["stone_deep"]))
    # Pointed arch voussoirs (both sides meeting at apex z = 3.55 m)
    for sx in (-1.0, 1.0):
        pts = [(sx * (hw + 0.10), 0.0, dh), (sx * (hw * 0.72), 0.0, dh + 0.62), (sx * (hw * 0.28), 0.0, dh + 1.02), (0.0, 0.0, dh + 1.18)]
        parts.append(make_tube_along_points(f"gol_ar_{sx}", pts, radii=0.14, sides=8, mat=mats["stone_pale"]))
    # Trefoil abstract stained-glass lancet accent above apex (no religious symbols)
    for cx, cz, mat in ((0.0, dh + 0.88, mats["glass_blue"]), (-0.26, dh + 0.64, mats["glass_ruby"]), (0.26, dh + 0.64, mats["glass_ruby"])):
        disc = revolve_profile(f"gol_g_{cx:.2f}", [(0.0, -0.04), (0.14, 0.0), (0.0, 0.04)], segments=10, mat=mat)
        disc.rotation_euler.x = math.pi * 0.5
        disc.location = (cx, 0.0, cz)
        parts.append(disc)
    return join_objects(parts, "go_lancet")


def build_go_floor() -> bpy.types.Object:
    mats = go_materials()
    parts: list[bpy.types.Object] = []
    # Varied flagstones w/ mortar & subtle inlaid stone circle maze
    parts.append(make_beveled_box("gofl_base", (3.0, 3.0, 0.06), (0.0, 0.0, 0.03), bevel=0.0, segments=1, mat=mats["stone_deep"]))
    for ix, (x, w) in enumerate(((-1.02, 0.90), (-0.02, 1.02), (1.02, 0.90))):
        for iy, (y, d) in enumerate(((-1.02, 0.90), (0.0, 1.00), (1.02, 0.90))):
            parts.append(make_beveled_box(f"gofl_f_{ix}_{iy}", (w, d, 0.015), (x, y, 0.065), bevel=0.004, segments=1, mat=mats["stone_pale"] if (ix + iy) % 2 == 0 else mats["stone_deep"]))
    for r0, r1, m in ((0.88, 0.96, mats["stone_pale"]), (0.58, 0.66, mats["stone_pale"]), (0.28, 0.36, mats["stone_pale"])):
        parts.append(revolve_profile(f"gofl_m_{r0:.2f}", [(r0, 0.068), (r1, 0.068), (r1, 0.075), (r0, 0.075)], segments=24, mat=m))
    return join_objects(parts, "go_floor")


def main() -> None:
    ensure_dirs()
    specs = [
        ("go_pier", build_go_pier, False, (0.0, 0.0, 2.0)),
        ("go_vault", build_go_vault, True, (0.0, 0.0, 0.1)),
        ("go_lancet", build_go_lancet, False, (0.0, 0.0, 1.4)),
        ("go_floor", build_go_floor, False, (0.0, 0.0, 0.0)),
    ]
    for aid, fn, flip, coff in specs:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        obj = fn()
        meta = export_asset_pipeline(
            obj,
            asset_id=aid,
            theme_id=THEME_ID,
            asset_class="arch",
            glb_out_dir=GLB_OUT_DIR,
            proof_out_dir=PROOF_OUT_DIR,
            bake_maps=True,
            closeup_target_offset=coff,
            samples=16,
            proof_flip_x_180=flip,
            reference_notes=[f"Gothic Cathedral B6.4 architecture ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
