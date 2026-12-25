"""
T-EGY-003 — Egyptian Temple Pylon Doorway (`egy_pylon_door`).
~3.4 m W x 0.55 m D x 3.8 m H with unobstructed 2.2 m W x 2.8 m H opening:
  - Battered (inward-sloping) sandstone pylon jambs.
  - Torus roll moulding framing outer edges & lintel with gold lashing bands.
  - Flared cavetto cornice with alternating painted feather reeds.
  - 2.0 m wide winged sun disc relief on both faces with 3 tiers of sculpted feathers.
  - Zero invented hieroglyphs.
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

from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box
from common import (
    GLB_OUT_DIR,
    PROOF_OUT_DIR,
    egy_materials,
    ensure_dirs,
    make_extruded_polygon,
)


def _add_winged_sun_disc(parts: list[bpy.types.Object], side_y: float, z_center: float, mats: dict) -> None:
    """Adds a 2.0 m wide sculpted winged sun disc relief with individual fanned feathers."""
    out_sign = -1.0 if side_y < 0 else 1.0
    # Smooth 28-segment gold sun disc with slight bevel dome
    disc_pts = [
        (math.cos(a) * 0.145, math.sin(a) * 0.145)
        for a in (k * math.tau / 28 for k in range(28))
    ]
    parts.append(make_extruded_polygon(
        f"egy_ws_disc_{side_y:.2f}",
        disc_pts,
        0.052,
        (0.0, side_y, z_center),
        mat=mats["gold"],
        bevel=0.012,
    ))
    # Subtle raised inner collar ring
    ring_pts = [
        (math.cos(a) * 0.112, math.sin(a) * 0.112)
        for a in (k * math.tau / 24 for k in range(24))
    ]
    parts.append(make_extruded_polygon(
        f"egy_ws_ring_{side_y:.2f}",
        ring_pts,
        0.060,
        (0.0, side_y + out_sign * 0.004, z_center),
        mat=mats["ochre"],
        bevel=0.006,
    ))

    # Individual fanned tapered feathers in 3 overlapping tiers spanning ~1.0 m each side
    tier_specs = [
        # (mat, count, base_z_off, inner_x, reach_x, droop_z, width_h, depth, y_shift)
        (mats["cobalt"],    9,  0.075, 0.16, 0.62,  0.045, 0.056, 0.036, 0.016),
        (mats["turquoise"], 11, 0.005, 0.15, 0.84, -0.025, 0.052, 0.032, 0.008),
        (mats["gold"],      11, -0.065, 0.14, 1.02, -0.095, 0.046, 0.028, 0.000),
    ]
    for sx in (-1.0, 1.0):
        # Twin graceful curved uraeus collars
        arc_pts = [
            (sx * 0.132, 0.050), (sx * 0.195, 0.032), (sx * 0.228, -0.045),
            (sx * 0.212, -0.118), (sx * 0.162, -0.132), (sx * 0.136, -0.088),
            (sx * 0.165, -0.042),
        ]
        parts.append(make_extruded_polygon(
            f"egy_ws_arc_{sx}_{side_y:.2f}",
            arc_pts,
            0.040,
            (0.0, side_y + out_sign * 0.006, z_center),
            mat=mats["gold"],
            bevel=0.005,
        ))
        for ti, (tmat, count, bz0, ix0, rx1, dz1, wh, dp, ysh) in enumerate(tier_specs):
            for fi in range(count):
                t = fi / max(1, count - 1)
                x0 = sx * (ix0 + t * (rx1 - ix0) * 0.64)
                x1 = sx * (ix0 + 0.12 + t * (rx1 - ix0) * 0.88)
                z0 = bz0 + (0.04 - 0.09 * t)
                z1 = z0 + dz1 * (0.4 + 0.6 * t) + 0.05 * math.sin(t * math.pi)
                xm = (x0 + x1) * 0.5
                zm = (z0 + z1) * 0.5 + 0.015
                hw = wh * (0.50 + 0.18 * (1.0 - t))
                f_pts = [
                    (x0, z0 - hw * 0.48),
                    (xm, zm - hw * 0.52),
                    (x1, z1 - hw * 0.16),
                    (x1 + sx * 0.018, z1),
                    (x1, z1 + hw * 0.18),
                    (xm, zm + hw * 0.52),
                    (x0, z0 + hw * 0.48),
                ]
                parts.append(make_extruded_polygon(
                    f"egy_fth_{sx}_{ti}_{fi}_{side_y:.2f}",
                    f_pts,
                    dp,
                    (0.0, side_y + out_sign * ysh, z_center),
                    mat=tmat,
                    bevel=0.004,
                ))


def build_egy_pylon_door() -> bpy.types.Object:
    mats = egy_materials()
    parts: list[bpy.types.Object] = []

    open_half_w = 1.10  # 2.2 m clear walking passage
    jamb_h = 2.85

    # Left & Right battered pylon jambs (wider at base 0.72 m, tapering inward to 0.50 m at top)
    for sx in (-1.0, 1.0):
        inner_x = sx * open_half_w
        outer_bot_x = sx * (open_half_w + 0.68)
        outer_top_x = sx * (open_half_w + 0.48)
        jamb_pts = [
            (inner_x, 0.00),
            (outer_bot_x, 0.00),
            (outer_top_x, jamb_h),
            (inner_x, jamb_h),
        ]
        if sx < 0:
            jamb_pts.reverse()
        parts.append(make_extruded_polygon(
            f"egy_jamb_{sx}",
            jamb_pts,
            0.52,
            (0.0, 0.0, 0.0),
            mat=mats["sandstone"],
            bevel=0.014,
        ))
        # Base plinth pad per jamb
        parts.append(make_beveled_box(
            f"egy_jamb_base_{sx}",
            (0.76, 0.60, 0.22),
            (sx * (open_half_w + 0.36), 0.0, 0.11),
            bevel=0.014,
            segments=1,
            mat=mats["sandstone_dark"],
        ))
        # Outer battered torus roll moulding with gold lashing bands
        torus_pts = [
            (outer_bot_x - sx * 0.04, 0.0),
            (outer_bot_x + sx * 0.06, 0.0),
            (outer_top_x + sx * 0.05, jamb_h + 0.52),
            (outer_top_x - sx * 0.04, jamb_h + 0.52),
        ]
        if sx < 0:
            torus_pts.reverse()
        parts.append(make_extruded_polygon(
            f"egy_torus_j_{sx}",
            torus_pts,
            0.56,
            (0.0, 0.0, 0.0),
            mat=mats["sandstone_dark"],
            bevel=0.024,
        ))
        for lz in (0.55, 1.15, 1.75, 2.35, 2.95):
            t = lz / (jamb_h + 0.52)
            lx = outer_bot_x + (outer_top_x - outer_bot_x) * t
            parts.append(make_beveled_box(
                f"egy_lash_{sx}_{lz:.2f}",
                (0.11, 0.58, 0.055),
                (lx, 0.0, lz),
                bevel=0.010,
                segments=1,
                mat=mats["gold"],
            ))

    # Lintel block above doorway (z = 2.82 - 3.42 m)
    parts.append(make_beveled_box(
        "egy_lintel",
        (3.26, 0.54, 0.60),
        (0.0, 0.0, 3.12),
        bevel=0.014,
        segments=1,
        mat=mats["sandstone"],
    ))
    # Inner turquoise & ochre doorway frame trim
    parts.append(make_beveled_box(
        "egy_inner_lintel_trim",
        (2.26, 0.57, 0.065),
        (0.0, 0.0, 2.83),
        bevel=0.008,
        segments=1,
        mat=mats["turquoise"],
    ))
    # Horizontal torus roll moulding separating lintel & cavetto
    parts.append(make_beveled_box(
        "egy_torus_top",
        (3.32, 0.60, 0.095),
        (0.0, 0.0, 3.42),
        bevel=0.032,
        segments=2,
        mat=mats["gold"],
    ))

    # Flared cavetto cornice crowning the pylon doorway (z = 3.45 - 3.85 m)
    parts.append(make_beveled_box(
        "egy_cav_base",
        (3.38, 0.66, 0.14),
        (0.0, 0.0, 3.53),
        bevel=0.014,
        segments=1,
        mat=mats["lapis"],
    ))
    parts.append(make_beveled_box(
        "egy_cav_flare",
        (3.62, 0.80, 0.19),
        (0.0, 0.0, 3.70),
        bevel=0.018,
        segments=1,
        mat=mats["sandstone"],
    ))
    parts.append(make_beveled_box(
        "egy_cav_cap",
        (3.68, 0.84, 0.07),
        (0.0, 0.0, 3.82),
        bevel=0.010,
        segments=1,
        mat=mats["ochre"],
    ))

    # Painted vertical cavetto feather reeds on both faces
    reed_mats = [mats["cobalt"], mats["turquoise"], mats["ochre"], mats["gold"]]
    for i in range(12):
        rx = -1.54 + i * 0.28
        rm = reed_mats[i % len(reed_mats)]
        parts.append(make_beveled_box(f"egy_door_reed_f_{i}", (0.12, 0.036, 0.22), (rx, -0.35, 3.59), bevel=0.006, segments=1, mat=rm))
        parts.append(make_beveled_box(f"egy_door_reed_b_{i}", (0.12, 0.036, 0.22), (rx, 0.35, 3.59), bevel=0.006, segments=1, mat=rm))

    # 2.0 m wide winged sun disc relief centered on front (-Y) and back (+Y) of lintel
    _add_winged_sun_disc(parts, -0.285, 3.12, mats)
    _add_winged_sun_disc(parts, 0.285, 3.12, mats)

    return join_objects(parts, "egy_pylon_door")


def main() -> None:
    ensure_dirs()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj = build_egy_pylon_door()
    meta = export_asset_pipeline(
        obj,
        asset_id="egy_pylon_door",
        theme_id="egyptian-temple",
        asset_class="arch",
        glb_out_dir=GLB_OUT_DIR,
        proof_out_dir=PROOF_OUT_DIR,
        bake_maps=True,
        closeup_target_offset=(0.0, 0.0, 1.25),
        samples=16,
        reference_notes=[
            "Classic Egyptian pylon doorway tapers inward (battered jambs) with clear 2.2 m passage.",
            "Torus roll moulding wraps vertical edges and lintel with rhythmic gold lashing bands.",
            "Flared cavetto cornice bears alternating polychrome feather reeds.",
            "Centered 2.0 m winged sun disc sweeps out in three layered feather tiers.",
            "Zero invented hieroglyphic glyphs on jambs or lintel.",
        ],
    )
    print("EGY_PYLON_DOOR_DONE", meta)


if __name__ == "__main__":
    main()
