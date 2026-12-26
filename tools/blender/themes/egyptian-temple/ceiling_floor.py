"""
T-EGY-004 — Egyptian Temple Ceiling (`egy_ceiling`) and Floor (`egy_floor`) bay modules.
  - egy_ceiling: 3.0 x 3.0 x 0.35 m deep lapis coffers, painted sandstone cross-beams,
    and raised 3D five-point gold stars grid.
  - egy_floor: 3.0 x 3.0 x 0.12 m irregular bevelled sandstone paving slabs, recessed dark
    mortar, subtle warm edge sand drift wedges, and central red granite processional runner.
"""

from __future__ import annotations

import random
import sys
from pathlib import Path

import bpy

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[3]
if str(REPO_ROOT / "tools" / "blender") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box
from common import (
    GLB_OUT_DIR,
    PROOF_OUT_DIR,
    egy_materials,
    ensure_dirs,
    make_extruded_polygon,
    make_five_point_star,
)


def build_egy_ceiling() -> bpy.types.Object:
    mats = egy_materials()
    parts: list[bpy.types.Object] = []

    # Deep lapis sky backing slab (z = 0.22 - 0.34 m)
    parts.append(make_beveled_box(
        "egy_ceil_lapis",
        (3.0, 3.0, 0.12),
        (0.0, 0.0, 0.28),
        bevel=0.008,
        segments=1,
        mat=mats["lapis"],
    ))

    # Painted sandstone perimeter beams & central cross-beam framing 2 deep sky coffers
    for sy in (-1.34, 1.34):
        parts.append(make_beveled_box(f"egy_beam_x_{sy:.2f}", (3.0, 0.32, 0.24), (0.0, sy, 0.12), bevel=0.014, segments=1, mat=mats["sandstone"]))
        parts.append(make_beveled_box(f"egy_beam_x_band_{sy:.2f}", (2.96, 0.12, 0.03), (0.0, sy, -0.008), bevel=0.005, segments=1, mat=mats["turquoise"]))
    for sx in (-1.34, 0.0, 1.34):
        parts.append(make_beveled_box(f"egy_beam_y_{sx:.2f}", (0.30, 2.52, 0.22), (sx, 0.0, 0.11), bevel=0.014, segments=1, mat=mats["sandstone"]))
        parts.append(make_beveled_box(f"egy_beam_y_band_{sx:.2f}", (0.10, 2.48, 0.03), (sx, 0.0, -0.008), bevel=0.005, segments=1, mat=mats["ochre"]))

    # Raised gold trim framing inside each coffer
    for cx in (-0.67, 0.67):
        parts.append(make_beveled_box(f"egy_cof_gold_n_{cx:.2f}", (1.04, 0.05, 0.04), (cx, 1.16, 0.19), bevel=0.004, segments=1, mat=mats["gold"]))
        parts.append(make_beveled_box(f"egy_cof_gold_s_{cx:.2f}", (1.04, 0.05, 0.04), (cx, -1.16, 0.19), bevel=0.004, segments=1, mat=mats["gold"]))

    # Grid of raised 3D five-point gold stars in both lapis sky coffers
    for cx in (-0.67, 0.67):
        for r_idx, sy in enumerate((-0.78, -0.26, 0.26, 0.78)):
            for c_idx, ox in enumerate((-0.26, 0.26)):
                parts.append(make_five_point_star(
                    f"egy_star_{cx:.1f}_{r_idx}_{c_idx}",
                    outer_r=0.072,
                    inner_r=0.028,
                    thickness=0.022,
                    location=(cx + ox, sy, 0.21),
                    mat=mats["gold"],
                ))

    return join_objects(parts, "egy_ceiling")


def build_egy_floor() -> bpy.types.Object:
    mats = egy_materials()
    rng = random.Random(9004)
    parts: list[bpy.types.Object] = []

    # Recessed dark mortar sub-floor
    parts.append(make_beveled_box(
        "egy_floor_mortar",
        (3.0, 3.0, 0.06),
        (0.0, 0.0, 0.03),
        bevel=0.003,
        segments=1,
        mat=mats["mortar"],
    ))

    # Central red granite processional runner (0.96 m wide along Y)
    runner_segs = 3
    for i in range(runner_segs):
        ry = -1.0 + i * 1.0
        parts.append(make_beveled_box(
            f"egy_runner_{i}",
            (0.92, 0.982, 0.055),
            (0.0, ry, 0.068),
            bevel=0.010,
            segments=1,
            mat=mats["granite_red"],
        ))

    # Lapis & gold inlaid border strips flanking the granite runner
    for sx in (-0.50, 0.50):
        parts.append(make_beveled_box(f"egy_inlay_gold_{sx:.2f}", (0.045, 2.98, 0.052), (sx, 0.0, 0.065), bevel=0.004, segments=1, mat=mats["gold"]))
        parts.append(make_beveled_box(f"egy_inlay_lapis_{sx:.2f}", (0.075, 2.98, 0.050), (sx + (0.065 if sx > 0 else -0.065), 0.0, 0.063), bevel=0.005, segments=1, mat=mats["lapis"]))

    # Irregular sandstone paving slabs on left (-1.50..-0.61) and right (0.61..1.50)
    row_splits = [(-1.50, -0.78), (-0.78, 0.14), (0.14, 0.86), (0.86, 1.50)]
    for side_idx, (x0, x1) in enumerate(((-1.50, -0.61), (0.61, 1.50))):
        for ri, (y0, y1) in enumerate(row_splits):
            cx = (x0 + x1) * 0.5
            cy = (y0 + y1) * 0.5
            sw = (x1 - x0) - 0.024
            sd = (y1 - y0) - 0.024
            sh = 0.050 + rng.uniform(-0.005, 0.006)
            smat = mats["sandstone"] if rng.random() > 0.25 else mats["sandstone_dark"]
            parts.append(make_beveled_box(
                f"egy_slab_{side_idx}_{ri}",
                (sw, sd, sh),
                (cx, cy, 0.04 + sh * 0.5),
                bevel=0.012,
                segments=1,
                mat=smat,
            ))

    # Subtle gently sloped organic sand drift wedges tapering cleanly down onto outer slab edges
    for sx in (-1.0, 1.0):
        edge_x = sx * 1.495
        wedge_pts = (
            [(edge_x, 0.088), (edge_x, 0.118), (edge_x - sx * 0.10, 0.108), (edge_x - sx * 0.24, 0.095), (edge_x - sx * 0.34, 0.088)]
            if sx > 0
            else [(edge_x, 0.088), (edge_x + 0.34, 0.088), (edge_x + 0.24, 0.095), (edge_x + 0.10, 0.108), (edge_x, 0.118)]
        )
        for dy in (-1.02, 0.04, 1.06):
            parts.append(make_extruded_polygon(
                f"egy_sand_wedge_{sx:.0f}_{dy:.2f}",
                wedge_pts,
                rng.uniform(0.58, 0.86),
                (0.0, dy, 0.0),
                mat=mats["sand_drift"],
                bevel=0.005,
            ))

    return join_objects(parts, "egy_floor")


def main() -> None:
    ensure_dirs()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ceil = build_egy_ceiling()
    meta_c = export_asset_pipeline(
        ceil,
        asset_id="egy_ceiling",
        theme_id="egyptian-temple",
        asset_class="arch",
        glb_out_dir=GLB_OUT_DIR,
        proof_out_dir=PROOF_OUT_DIR,
        bake_maps=True,
        closeup_target_offset=(0.0, 0.0, 0.0),
        samples=16,
        proof_flip_x_180=True,
        reference_notes=[
            "Deep lapis blue sky ceiling represents the night sky above the sanctuary.",
            "Raised five-point gold stars repeat in a calm architectural grid.",
            "Painted sandstone beams divide the ceiling into recessed coffers.",
            "Geometric turquoise and ochre bands echo the wall frieze palette.",
            "Matte plaster roughness keeps starlight soft without harsh specular glare.",
        ],
    )
    print("EGY_CEILING_DONE", meta_c)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    flr = build_egy_floor()
    meta_f = export_asset_pipeline(
        flr,
        asset_id="egy_floor",
        theme_id="egyptian-temple",
        asset_class="arch",
        glb_out_dir=GLB_OUT_DIR,
        proof_out_dir=PROOF_OUT_DIR,
        bake_maps=True,
        closeup_target_offset=(0.0, 0.0, 0.02),
        samples=16,
        reference_notes=[
            "Large irregular bevelled sandstone slabs sit over dark recessed mortar.",
            "Central red granite processional runner anchors the axial temple sightline.",
            "Crisp gold and lapis inlay strips frame the granite runner cleanly.",
            "Subtle drifted warm sand softens outer paving seams.",
            "Flat top elevation ensures smooth character walking and zero z-fighting.",
        ],
    )
    print("EGY_FLOOR_DONE", meta_f)


if __name__ == "__main__":
    main()
