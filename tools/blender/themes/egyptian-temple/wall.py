"""
T-EGY-001 — Egyptian Temple Wall Module (`egy_wall`).
3.0 m W x 0.28 m D x 3.8 m H:
  - Ashlar sandstone running-bond blocks (0.90 x 0.45 m) with subtle bevel & depth relief.
  - Calm hanging zone between z = 0.9 m and 2.4 m (B2/Part C section 2).
  - Painted R12 lotus, papyrus, and sun-disc geometric frieze band at z = 2.7 - 3.3 m.
  - Base plinth trim & flared cavetto cap moulding. Zero invented hieroglyphs.
"""

from __future__ import annotations

import math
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
from phase9_lib.recipes import join_objects, make_beveled_box, set_smooth
from common import (
    GLB_OUT_DIR,
    PROOF_OUT_DIR,
    egy_materials,
    ensure_dirs,
    make_extruded_polygon,
)


def build_egy_wall() -> bpy.types.Object:
    mats = egy_materials()
    rng = random.Random(9001)
    parts: list[bpy.types.Object] = []

    wall_w = 3.0
    wall_d = 0.26
    wall_h = 3.8

    # Solid recessed core preventing any light leaks between mortar joints
    parts.append(make_beveled_box(
        "egy_wall_core",
        (wall_w - 0.01, wall_d - 0.05, wall_h - 0.16),
        (0.0, 0.0, (wall_h - 0.16) * 0.5 + 0.04),
        bevel=0.004,
        segments=1,
        mat=mats["mortar"],
    ))

    # Stepped sandstone base plinth (0.0 - 0.28 m)
    parts.append(make_beveled_box("egy_wall_plinth", (wall_w, wall_d + 0.08, 0.24), (0.0, 0.0, 0.12), bevel=0.012, segments=1, mat=mats["sandstone_dark"]))
    parts.append(make_beveled_box("egy_wall_plinth_cap", (wall_w, wall_d + 0.05, 0.05), (0.0, 0.0, 0.265), bevel=0.008, segments=1, mat=mats["ochre"]))

    # Exact 6 ashlar sandstone courses filling z = 0.29..2.68 m seamlessly (zero mortar gap under frieze)
    n_courses = 6
    course_h = (2.68 - 0.29) / n_courses
    for row in range(n_courses):
        z = 0.29 + row * course_h
        in_hanging_zone = 0.85 <= z + course_h * 0.5 <= 2.45
        jitter = 0.004 if in_hanging_zone else 0.011
        block_w = 0.75 if row % 2 == 0 else 0.60
        offset = -wall_w * 0.5
        if row % 2 == 1:
            # Half starter block
            w0 = 0.375
            d_var = wall_d + rng.uniform(-jitter, jitter)
            parts.append(make_beveled_box(
                f"ash_{row}_s",
                (w0 - 0.012, d_var, course_h - 0.011),
                (offset + w0 * 0.5, 0.0, z + course_h * 0.5),
                bevel=0.009,
                segments=1,
                mat=mats["sandstone"] if rng.random() > 0.2 else mats["sandstone_dark"],
            ))
            offset += w0

        col = 0
        while offset < wall_w * 0.5 - 0.02:
            bw = min(block_w, wall_w * 0.5 - offset)
            d_var = wall_d + rng.uniform(-jitter, jitter)
            parts.append(make_beveled_box(
                f"ash_{row}_{col}",
                (bw - 0.012, d_var, course_h - 0.011),
                (offset + bw * 0.5, 0.0, z + course_h * 0.5),
                bevel=0.010,
                segments=1,
                mat=mats["sandstone"] if rng.random() > 0.22 else mats["sandstone_dark"],
            ))
            offset += bw
            col += 1

    # Painted frieze backing panel (z = 2.68 - 3.34 m) — both sides (-Y front, +Y back)
    parts.append(make_beveled_box("egy_frieze_bg", (wall_w, wall_d + 0.01, 0.66), (0.0, 0.0, 3.01), bevel=0.004, segments=1, mat=mats["sandstone"]))

    # Horizontal polychrome border bands (lapis, turquoise, red ochre, gold)
    band_specs = [
        (2.70, 0.045, mats["cobalt"]),
        (2.755, 0.032, mats["gold"]),
        (2.795, 0.030, mats["ochre"]),
        (3.235, 0.030, mats["ochre"]),
        (3.275, 0.032, mats["gold"]),
        (3.325, 0.048, mats["turquoise"]),
    ]
    for idx, (bz, bh, bmat) in enumerate(band_specs):
        parts.append(make_beveled_box(f"egy_band_{idx}", (wall_w, wall_d + 0.045, bh), (0.0, 0.0, bz), bevel=0.004, segments=1, mat=bmat))

    # Raised R12 lotus, papyrus, and smooth sun-disc reliefs (5 repeating bays across 3.0 m)
    lotus_pts = [
        (-0.020, 0.00), (0.020, 0.00), (0.026, 0.07), (0.056, 0.11),
        (0.102, 0.18), (0.122, 0.255), (0.088, 0.242), (0.056, 0.195),
        (0.054, 0.270), (0.030, 0.245), (0.014, 0.305), (0.00, 0.328),
        (-0.014, 0.305), (-0.030, 0.245), (-0.054, 0.270), (-0.056, 0.195),
        (-0.088, 0.242), (-0.122, 0.255), (-0.102, 0.18), (-0.056, 0.11),
        (-0.026, 0.07),
    ]
    papyrus_pts = [
        (-0.015, 0.00), (0.015, 0.00), (0.018, 0.12), (0.036, 0.16),
        (0.076, 0.205), (0.108, 0.255), (0.095, 0.285), (0.068, 0.296),
        (0.042, 0.312), (0.018, 0.308), (0.00, 0.322), (-0.018, 0.308),
        (-0.042, 0.312), (-0.068, 0.296), (-0.095, 0.285), (-0.108, 0.255),
        (-0.076, 0.205), (-0.036, 0.16), (-0.018, 0.12),
    ]
    disc_pts = [
        (math.cos(a) * 0.060, math.sin(a) * 0.060)
        for a in (k * math.tau / 24 for k in range(24))
    ]
    for bay in range(5):
        bx = -1.20 + bay * 0.60
        for side_y in (-wall_d * 0.5 - 0.020, wall_d * 0.5 + 0.020):
            if bay % 2 == 0:
                motif = make_extruded_polygon(
                    f"lotus_{bay}_{side_y:.2f}",
                    lotus_pts,
                    0.030,
                    (bx, side_y, 2.84),
                    mat=mats["turquoise"],
                    bevel=0.005,
                )
            else:
                motif = make_extruded_polygon(
                    f"papyrus_{bay}_{side_y:.2f}",
                    papyrus_pts,
                    0.030,
                    (bx, side_y, 2.84),
                    mat=mats["cobalt"],
                    bevel=0.005,
                )
            parts.append(motif)
            parts.append(make_extruded_polygon(
                f"sundisc_{bay}_{side_y:.2f}",
                disc_pts,
                0.028,
                (bx + 0.30 if bay < 4 else bx - 0.30, side_y, 3.01),
                mat=mats["gold"],
                bevel=0.006,
            ))

    # Top torus roll + flared cavetto cornice (z = 3.36 - 3.80 m)
    parts.append(make_beveled_box("egy_torus", (wall_w, wall_d + 0.08, 0.075), (0.0, 0.0, 3.39), bevel=0.025, segments=2, mat=mats["gold"]))
    parts.append(make_beveled_box("egy_cav_mid", (wall_w, wall_d + 0.14, 0.16), (0.0, 0.0, 3.51), bevel=0.014, segments=1, mat=mats["lapis"]))
    parts.append(make_beveled_box("egy_cav_lip", (wall_w, wall_d + 0.24, 0.14), (0.0, 0.0, 3.69), bevel=0.016, segments=1, mat=mats["sandstone"]))

    # Painted vertical cavetto reeds on front and back
    reed_mats = [mats["cobalt"], mats["turquoise"], mats["ochre"], mats["gold"]]
    for r_idx in range(10):
        rx = -1.35 + r_idx * 0.30
        rm = reed_mats[r_idx % len(reed_mats)]
        parts.append(make_beveled_box(f"reed_f_{r_idx}", (0.11, 0.028, 0.18), (rx, -wall_d * 0.5 - 0.075, 3.52), bevel=0.005, segments=1, mat=rm))
        parts.append(make_beveled_box(f"reed_b_{r_idx}", (0.11, 0.028, 0.18), (rx, wall_d * 0.5 + 0.075, 3.52), bevel=0.005, segments=1, mat=rm))

    return join_objects(parts, "egy_wall")


def main() -> None:
    ensure_dirs()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj = build_egy_wall()
    meta = export_asset_pipeline(
        obj,
        asset_id="egy_wall",
        theme_id="egyptian-temple",
        asset_class="arch",
        glb_out_dir=GLB_OUT_DIR,
        proof_out_dir=PROOF_OUT_DIR,
        bake_maps=True,
        closeup_target_offset=(0.0, 0.0, 1.05),
        samples=16,
        reference_notes=[
            "Karnak/Luxor temple walls keep calm ashlar masonry in the lower human-scale zone.",
            "Polychrome frieze bands (turquoise, lapis, ochre, gold) live high above eye level.",
            "Stylized lotus blossoms and papyrus umbels alternate rhythmically with zero text.",
            "Running-bond sandstone blocks vary slightly in depth and tone for hand-hewn feel.",
            "Flared cavetto cornice with torus roll crowns the wall cleanly.",
        ],
    )
    print("EGY_WALL_DONE", meta)


if __name__ == "__main__":
    main()
