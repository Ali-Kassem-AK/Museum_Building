"""
T-EGY-002 — Egyptian Temple Papyrus Bundle Column (`egy_column`).
4.6 m tall, diameter ~0.58 m:
  - Stepped circular sandstone base + 8 painted clasping base leaves.
  - 8-stem papyrus bundle shaft with organic taper toward neck.
  - 5 horizontal binding rings in red ochre, lapis, turquoise, and gold.
  - Open flared bell papyrus capital with layered sculpted upright petals.
  - Square bevelled sandstone abacus crowning the capital.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[3]
if str(REPO_ROOT / "tools" / "blender") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, revolve_profile, set_smooth
from common import (
    GLB_OUT_DIR,
    PROOF_OUT_DIR,
    egy_materials,
    ensure_dirs,
)


def _build_bundled_shaft(
    name: str,
    z0: float,
    z1: float,
    stems: int = 8,
    mat: bpy.types.Material | None = None,
) -> bpy.types.Object:
    """Builds an 8-lobed bundled papyrus column shaft with subtle entasis & tapered neck."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    segs = stems * 5
    rings_n = 14
    rings = []

    for ri in range(rings_n + 1):
        t = ri / rings_n
        z = z0 + (z1 - z0) * t
        # Egyptian papyrus shafts swell gently near 1/4 height then taper to the bound neck
        base_r = 0.275 + 0.032 * math.sin(t * math.pi) - 0.055 * (t ** 1.35)
        lobe_amp = 0.048 * (1.0 - 0.14 * t)
        ring = []
        for si in range(segs):
            ang = (si / segs) * math.tau
            # Crisp 8-stem papyrus bundle with rounded stems and sharp concave valleys
            lobe = abs(math.sin(ang * stems * 0.5)) ** 0.52
            r = base_r + lobe_amp * (lobe - 0.50)
            ring.append(bm.verts.new((math.cos(ang) * r, math.sin(ang) * r, z)))
        rings.append(ring)

    for ri in range(rings_n):
        r0, r1 = rings[ri], rings[ri + 1]
        for si in range(segs):
            ns = (si + 1) % segs
            bm.faces.new((r0[si], r0[ns], r1[ns], r1[si]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    set_smooth(obj, 55.0)
    return obj


def _build_base_leaf(
    name: str,
    ang: float,
    base_z: float,
    height: float,
    width: float,
    r_base: float,
    r_tip: float,
    mat: bpy.types.Material,
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rows = 6
    segs = 5
    grid = []
    for ri in range(rows + 1):
        t = ri / rows
        z = base_z + height * t
        r = r_base + (r_tip - r_base) * (t ** 0.85) + 0.012 * math.sin(t * math.pi)
        w = width * math.sin((1.0 - t * 0.92) * math.pi * 0.5)
        row_v = []
        for si in range(segs):
            u = (si / (segs - 1)) * 2.0 - 1.0
            a = ang + u * (w / max(0.15, r))
            dr = 0.014 * (1.0 - u * u) * (1.0 - 0.30 * t)
            row_v.append(bm.verts.new((math.cos(a) * (r + dr), math.sin(a) * (r + dr), z)))
        grid.append(row_v)

    for ri in range(rows):
        for si in range(segs - 1):
            bm.faces.new((grid[ri][si], grid[ri][si + 1], grid[ri + 1][si + 1], grid[ri + 1][si]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    # Thin hugging petal relief matching bell curvature cleanly at 0.5 m
    mod = obj.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = 0.012
    mod.offset = 0.0
    obj.data.materials.append(mat)
    set_smooth(obj, 62.0)
    return obj


def build_egy_column() -> bpy.types.Object:
    mats = egy_materials()
    parts: list[bpy.types.Object] = []

    # 1. Stepped circular sandstone base (z = 0.0 - 0.34 m)
    base_prof = [
        (0.46, 0.00), (0.46, 0.14), (0.42, 0.17),
        (0.39, 0.24), (0.34, 0.30), (0.29, 0.34),
    ]
    parts.append(revolve_profile("egy_col_base", base_prof, segments=24, mat=mats["sandstone_dark"], cap_bottom=True, cap_top=True))

    # 2. 8 sculpted painted base leaves clasping the lower shaft
    leaf_mats = [mats["turquoise"], mats["cobalt"]]
    for i in range(8):
        ang = (i / 8) * math.tau
        parts.append(_build_base_leaf(
            f"egy_base_leaf_{i}",
            ang,
            base_z=0.31,
            height=0.52,
            width=0.095,
            r_base=0.29,
            r_tip=0.278,
            mat=leaf_mats[i % 2],
        ))

    # 3. 8-stem papyrus bundle shaft (z = 0.32 - 3.38 m)
    parts.append(_build_bundled_shaft("egy_col_shaft", 0.32, 3.38, stems=8, mat=mats["sandstone"]))

    # 4. 5 horizontal binding rings around the upper neck (z = 3.16 - 3.54 m)
    ring_specs = [
        (3.16, 0.055, 0.258, mats["ochre"]),
        (3.23, 0.055, 0.252, mats["cobalt"]),
        (3.30, 0.055, 0.248, mats["gold"]),
        (3.37, 0.055, 0.245, mats["turquoise"]),
        (3.44, 0.062, 0.250, mats["ochre"]),
    ]
    for idx, (rz, rh, rr, rmat) in enumerate(ring_specs):
        prof = [
            (rr - 0.012, rz),
            (rr + 0.024, rz + rh * 0.25),
            (rr + 0.028, rz + rh * 0.50),
            (rr + 0.024, rz + rh * 0.75),
            (rr - 0.012, rz + rh),
        ]
        parts.append(revolve_profile(f"egy_neck_ring_{idx}", prof, segments=20, mat=rmat))

    # 5. Open bell-shaped papyrus capital (z = 3.48 - 4.30 m)
    cap_prof = [
        (0.240, 3.48), (0.268, 3.60), (0.318, 3.76), (0.398, 3.94),
        (0.495, 4.10), (0.558, 4.22), (0.545, 4.30), (0.440, 4.30),
    ]
    parts.append(revolve_profile("egy_col_capital", cap_prof, segments=24, mat=mats["sandstone"], cap_top=True))

    # Layered upright sculpted papyrus petals around the bell (outer & inner staggered tiers)
    petal_mats_outer = [mats["turquoise"], mats["cobalt"], mats["ochre"]]
    for i in range(12):
        ang = (i / 12) * math.tau
        parts.append(_build_base_leaf(
            f"egy_cap_petal_o_{i}",
            ang,
            base_z=3.54,
            height=0.68,
            width=0.105,
            r_base=0.255,
            r_tip=0.552,
            mat=petal_mats_outer[i % len(petal_mats_outer)],
        ))
    # Gold rim band crowning the open papyrus bell
    rim_prof = [
        (0.515, 4.18), (0.570, 4.23), (0.562, 4.29), (0.500, 4.30),
    ]
    parts.append(revolve_profile("egy_cap_rim_gold", rim_prof, segments=24, mat=mats["gold"]))

    # 6. Square bevelled sandstone abacus (z = 4.30 - 4.60 m)
    parts.append(make_beveled_box(
        "egy_col_abacus",
        (0.76, 0.76, 0.30),
        (0.0, 0.0, 4.45),
        bevel=0.022,
        segments=1,
        mat=mats["sandstone_dark"],
    ))

    return join_objects(parts, "egy_column")


def main() -> None:
    ensure_dirs()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj = build_egy_column()
    meta = export_asset_pipeline(
        obj,
        asset_id="egy_column",
        theme_id="egyptian-temple",
        asset_class="arch",
        glb_out_dir=GLB_OUT_DIR,
        proof_out_dir=PROOF_OUT_DIR,
        bake_maps=True,
        closeup_target_offset=(0.0, 0.0, 1.55),
        samples=16,
        reference_notes=[
            "Great Hypostyle Hall open papyrus bundle columns rise ~4.6 m in gallery scale.",
            "8 vertical lobes form the shaft with rounded ridges and recessed valleys.",
            "5 horizontal polychrome neck rings lash the papyrus bundle beneath the bell.",
            "Open bell capital flares sharply with upright layered painted petals.",
            "Square sandstone abacus seats flush atop the capital bell.",
        ],
    )
    print("EGY_COLUMN_DONE", meta)


if __name__ == "__main__":
    main()
