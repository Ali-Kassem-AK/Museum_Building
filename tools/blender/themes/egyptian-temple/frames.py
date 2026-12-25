"""
T-EGY-014 — Egyptian Temple 3 Gallery Frame Profiles (`egy_frame_1`, `egy_frame_2`, `egy_frame_3`).
Class: arch (<= 3,000 tris / <= 60 KB LOD0, <= 200 tris / <= 30 KB LOD1). Outer size ~1.20 x 0.90 m.
  - egy_frame_1: Gilded stepped frame crowned with flared cavetto cornice top & polychrome reeds.
  - egy_frame_2: Deep lapis frame with raised gold bead inner liner & corner bosses.
  - egy_frame_3: Carved sandstone stepped bevel frame with recessed rosette corner bosses & gold fillet.
"""

from __future__ import annotations

import sys
from pathlib import Path

import bpy

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[3]
if str(REPO_ROOT / "tools" / "blender") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from common import GLB_OUT_DIR, PROOF_OUT_DIR, egy_materials, ensure_dirs
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box


def _base_frame_rails(prefix: str, w: float, h: float, bar_w: float, depth: float, mat: bpy.types.Material, inner_mat: bpy.types.Material) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    hw, hh = w * 0.5, h * 0.5
    # Outer 4 mitred rails
    parts.append(make_beveled_box(f"{prefix}_top", (w, depth, bar_w), (0.0, 0.0, hh - bar_w * 0.5), bevel=0.008, segments=1, mat=mat))
    parts.append(make_beveled_box(f"{prefix}_bot", (w, depth, bar_w), (0.0, 0.0, -hh + bar_w * 0.5), bevel=0.008, segments=1, mat=mat))
    parts.append(make_beveled_box(f"{prefix}_l", (bar_w, depth, h - bar_w * 2), (-hw + bar_w * 0.5, 0.0, 0.0), bevel=0.008, segments=1, mat=mat))
    parts.append(make_beveled_box(f"{prefix}_r", (bar_w, depth, h - bar_w * 2), (hw - bar_w * 0.5, 0.0, 0.0), bevel=0.008, segments=1, mat=mat))
    # Inner stepped fillet liner
    iw, ih = w - bar_w * 1.65, h - bar_w * 1.65
    fw = 0.020
    parts.append(make_beveled_box(f"{prefix}_itop", (iw, depth + 0.012, fw), (0.0, -0.006, ih * 0.5), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{prefix}_ibot", (iw, depth + 0.012, fw), (0.0, -0.006, -ih * 0.5), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{prefix}_il", (fw, depth + 0.012, ih), (-iw * 0.5, -0.006, 0.0), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{prefix}_ir", (fw, depth + 0.012, ih), (iw * 0.5, -0.006, 0.0), bevel=0.004, segments=1, mat=inner_mat))
    return parts


def build_egy_frame_1() -> bpy.types.Object:
    mats = egy_materials()
    parts = _base_frame_rails("ef1", 1.20, 0.90, 0.095, 0.068, mats["gold"], mats["cobalt"])
    # Flared cavetto cornice crown along top rail
    parts.append(make_beveled_box("ef1_torus", (1.24, 0.088, 0.032), (0.0, -0.012, 0.455), bevel=0.010, segments=1, mat=mats["gold"]))
    parts.append(make_beveled_box("ef1_cav", (1.30, 0.115, 0.072), (0.0, -0.022, 0.505), bevel=0.012, segments=1, mat=mats["lapis"]))
    parts.append(make_beveled_box("ef1_cap", (1.34, 0.130, 0.028), (0.0, -0.028, 0.552), bevel=0.008, segments=1, mat=mats["gold"]))
    reed_mats = [mats["cobalt"], mats["turquoise"], mats["ochre"], mats["gold"]]
    for i in range(9):
        rx = -0.52 + i * 0.13
        parts.append(make_beveled_box(f"ef1_reed_{i}", (0.048, 0.024, 0.058), (rx, -0.076, 0.505), bevel=0.004, segments=1, mat=reed_mats[i % 4]))
    return join_objects(parts, "egy_frame_1")


def build_egy_frame_2() -> bpy.types.Object:
    mats = egy_materials()
    parts = _base_frame_rails("ef2", 1.20, 0.90, 0.082, 0.058, mats["lapis"], mats["gold"])
    for sx in (-0.558, 0.558):
        for sz in (-0.408, 0.408):
            parts.append(make_beveled_box(f"ef2_boss_{sx:.2f}_{sz:.2f}", (0.095, 0.072, 0.095), (sx, -0.006, sz), bevel=0.012, segments=1, mat=mats["gold"]))
            parts.append(make_beveled_box(f"ef2_in_{sx:.2f}_{sz:.2f}", (0.048, 0.080, 0.048), (sx, -0.010, sz), bevel=0.006, segments=1, mat=mats["turquoise"]))
    return join_objects(parts, "egy_frame_2")


def build_egy_frame_3() -> bpy.types.Object:
    mats = egy_materials()
    parts = _base_frame_rails("ef3", 1.20, 0.90, 0.092, 0.064, mats["sandstone"], mats["gold"])
    for sx in (-0.554, 0.554):
        for sz in (-0.404, 0.404):
            parts.append(make_beveled_box(f"ef3_ros_{sx:.2f}_{sz:.2f}", (0.096, 0.074, 0.096), (sx, -0.005, sz), bevel=0.014, segments=1, mat=mats["ochre"]))
            parts.append(make_beveled_box(f"ef3_rc_{sx:.2f}_{sz:.2f}", (0.042, 0.082, 0.042), (sx, -0.009, sz), bevel=0.008, segments=1, mat=mats["gold"]))
    return join_objects(parts, "egy_frame_3")


def main(only: set[str] | None = None) -> None:
    ensure_dirs()
    builders = [
        ("egy_frame_1", build_egy_frame_1),
        ("egy_frame_2", build_egy_frame_2),
        ("egy_frame_3", build_egy_frame_3),
    ]
    for aid, fn in builders:
        if only and aid not in only:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        obj = fn()
        meta = export_asset_pipeline(
            obj,
            asset_id=aid,
            theme_id="egyptian-temple",
            asset_class="arch",
            glb_out_dir=GLB_OUT_DIR,
            proof_out_dir=PROOF_OUT_DIR,
            bake_maps=True,
            closeup_target_offset=(0.0, 0.0, 0.25),
            samples=16,
            reference_notes=[f"Egyptian Temple R7 gallery frame profile ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
