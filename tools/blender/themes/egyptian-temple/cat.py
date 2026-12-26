"""
T-EGY-007 — Egyptian Temple Seated Basalt Cat (`egy_cat`).
Rework #1:
  - Graceful ovoid feline skull tapering to a delicate triangular cat muzzle (no boxy snout).
  - Clearly visible almond gold-rimmed turquoise eyes flush on the upper face plane.
  - Smooth rounded feline shoulders blending naturally into chest & slender front legs.
  - Rounded muscular haunches, curled tail, tall ears, gold beaded collar + pendant, gold earring.
Limits (A4): LOD0 <= 9,000 tris, LOD1 <= 3,000 tris, LOD0 <= 120 KB.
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

from common import GLB_OUT_DIR, PROOF_OUT_DIR, egy_materials, ensure_dirs
from phase9_lib.materials import get_material
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, revolve_profile, set_smooth
from phase9_lib.statues import build_sculpted_limb


def _make_ellipsoid(name: str, loc: tuple[float, float, float], radii: tuple[float, float, float], mat: bpy.types.Material, segs: int = 18) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=14, radius=1.0)
    for v in bm.verts:
        v.co.x *= radii[0]
        v.co.y *= radii[1]
        v.co.z *= radii[2]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    set_smooth(obj, 68.0)
    return obj


def build_egy_cat() -> bpy.types.Object:
    mats = egy_materials()
    basalt = get_material("M_BASALT")
    gold = mats["gold"]
    turq = mats["turquoise"]
    parts: list[bpy.types.Object] = []

    # 1. Sleek stepped basalt & sandstone plinth base (0.11 m tall)
    p = 0.11
    parts.append(make_beveled_box("egy_cat_plinth_a", (0.38, 0.48, 0.065), (0.0, 0.02, 0.0325), bevel=0.012, mat=mats["sandstone_dark"]))
    parts.append(make_beveled_box("egy_cat_plinth_b", (0.33, 0.43, 0.045), (0.0, 0.02, 0.0875), bevel=0.008, mat=basalt))
    parts.append(make_beveled_box("egy_cat_plinth_g", (0.34, 0.44, 0.012), (0.0, 0.02, 0.068), bevel=0.002, mat=gold))

    s = 0.80
    # 2. Upright graceful spine & chest (smooth anatomical taper)
    spine_pts = [
        (0.0, 0.065 * s, p + 0.09 * s),
        (0.0, 0.048 * s, p + 0.24 * s),
        (0.0, 0.000 * s, p + 0.40 * s),
        (0.0, -0.038 * s, p + 0.53 * s),
        (0.0, -0.036 * s, p + 0.65 * s),
    ]
    spine_r = [
        (0.112 * s, 0.122 * s),
        (0.098 * s, 0.105 * s),
        (0.092 * s, 0.100 * s),
        (0.066 * s, 0.072 * s),
        (0.046 * s, 0.050 * s),
    ]
    parts.append(build_sculpted_limb("egy_cat_spine", spine_pts, spine_r, segments=20, mat=basalt))

    # Rounded chest cap & shoulder blades blending smoothly into front legs
    parts.append(_make_ellipsoid("egy_cat_chest", (0.0, -0.035 * s, p + 0.43 * s), (0.092 * s, 0.082 * s, 0.115 * s), basalt))
    for sx in (-1.0, 1.0):
        # Rounded shoulder cap merging chest and front leg
        parts.append(_make_ellipsoid("egy_cat_shldr", (sx * 0.056 * s, -0.052 * s, p + 0.43 * s), (0.046 * s, 0.050 * s, 0.068 * s), basalt))
        # Slender graceful front leg
        parts.append(build_sculpted_limb(
            f"egy_cat_fleg_{sx}",
            [(sx * 0.054 * s, -0.092 * s, p + 0.025 * s), (sx * 0.052 * s, -0.082 * s, p + 0.24 * s), (sx * 0.056 * s, -0.055 * s, p + 0.43 * s)],
            [(0.024 * s, 0.028 * s), (0.023 * s, 0.026 * s), (0.038 * s, 0.040 * s)],
            segments=14,
            mat=basalt,
        ))
        # Delicate rounded paw
        parts.append(_make_ellipsoid(f"egy_cat_paw_{sx}", (sx * 0.054 * s, -0.112 * s, p + 0.018 * s), (0.030 * s, 0.042 * s, 0.020 * s), basalt))
        # Smooth muscular folded hind haunch
        parts.append(_make_ellipsoid(f"egy_cat_haunch_{sx}", (sx * 0.072 * s, 0.062 * s, p + 0.145 * s), (0.066 * s, 0.105 * s, 0.125 * s), basalt))
        parts.append(_make_ellipsoid(f"egy_cat_hpaw_{sx}", (sx * 0.076 * s, -0.018 * s, p + 0.020 * s), (0.028 * s, 0.046 * s, 0.022 * s), basalt))

    # Curled tail wrapping neatly around right haunch flush on plinth
    parts.append(build_sculpted_limb(
        "egy_cat_tail",
        [(0.0, 0.145 * s, p + 0.032 * s), (0.125 * s, 0.155 * s, p + 0.022 * s), (0.155 * s, 0.038 * s, p + 0.020 * s), (0.108 * s, -0.078 * s, p + 0.020 * s)],
        [(0.022 * s, 0.022 * s), (0.020 * s, 0.020 * s), (0.016 * s, 0.016 * s), (0.011 * s, 0.011 * s)],
        segments=12,
        mat=basalt,
    ))

    # 3. Graceful domed feline skull seamlessly seated onto connected arched neck
    parts.append(build_sculpted_limb(
        "egy_cat_neck_bridge",
        [(0.0, -0.036 * s, p + 0.50 * s), (0.0, -0.042 * s, p + 0.61 * s), (0.0, -0.046 * s, p + 0.70 * s)],
        [(0.068 * s, 0.072 * s), (0.056 * s, 0.062 * s), (0.052 * s, 0.058 * s)],
        segments=18,
        mat=basalt,
    ))
    hz = p + 0.695 * s
    hy = -0.048 * s
    parts.append(_make_ellipsoid("egy_cat_skull", (0.0, hy, hz), (0.062 * s, 0.072 * s, 0.068 * s), basalt))
    # Subtle smooth muzzle wedge & delicate feline chin
    parts.append(_make_ellipsoid("egy_cat_muzzle", (0.0, hy - 0.052 * s, hz - 0.016 * s), (0.032 * s, 0.044 * s, 0.026 * s), basalt))
    parts.append(_make_ellipsoid("egy_cat_nose", (0.0, hy - 0.090 * s, hz - 0.008 * s), (0.011 * s, 0.008 * s, 0.008 * s), gold))

    # Tall regal pointed Egyptian cat ears
    for sx in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"egy_cat_ear_{sx}",
            [(sx * 0.040 * s, hy + 0.006 * s, hz + 0.040 * s), (sx * 0.052 * s, hy + 0.004 * s, hz + 0.112 * s), (sx * 0.054 * s, hy + 0.002 * s, hz + 0.162 * s)],
            [(0.024 * s, 0.016 * s), (0.016 * s, 0.010 * s), (0.004 * s, 0.003 * s)],
            segments=10,
            mat=basalt,
        ))

    # 4. Sleek inlaid almond gold-rimmed turquoise eyes (tucked flush into skull brow, never bulging)
    for sx in (-1.0, 1.0):
        ex = sx * 0.030 * s
        ey = hy - 0.051 * s
        ez = hz + 0.012 * s
        parts.append(_make_ellipsoid(f"egy_cat_eye_g_{sx}", (ex, ey, ez), (0.014 * s, 0.008 * s, 0.009 * s), gold, segs=12))
        parts.append(_make_ellipsoid(f"egy_cat_eye_t_{sx}", (ex, ey - 0.003 * s, ez), (0.009 * s, 0.006 * s, 0.006 * s), turq, segs=10))

    # 5. Broad gold & turquoise beaded collar draping snugly over upper chest/neck base
    cz = p + 0.56 * s
    col_gold = revolve_profile(
        "egy_cat_collar_gold",
        [(0.052, cz + 0.032), (0.088, cz - 0.004), (0.086, cz - 0.018), (0.052, cz + 0.004)],
        segments=20,
        mat=gold,
    )
    col_gold.location = (0.0, -0.036 * s, 0.0)
    parts.append(col_gold)
    col_turq = revolve_profile(
        "egy_cat_collar_turq",
        [(0.068, cz + 0.012), (0.092, cz - 0.008), (0.088, cz - 0.018), (0.066, cz - 0.006)],
        segments=20,
        mat=turq,
    )
    col_turq.location = (0.0, -0.036 * s, 0.0)
    parts.append(col_turq)
    parts.append(make_beveled_box(
        "egy_cat_pendant",
        (0.034, 0.014, 0.048),
        (0.0, -0.036 * s - 0.088, cz - 0.038),
        bevel=0.008,
        mat=gold,
    ))

    # Gold ring earring on right ear
    ear_ring = revolve_profile(
        "egy_cat_earring",
        [(0.015, -0.004), (0.021, 0.0), (0.015, 0.004), (0.011, 0.0)],
        segments=16,
        mat=gold,
    )
    ear_ring.rotation_euler.y = math.pi * 0.5
    ear_ring.location = (0.052 * s, hy + 0.004 * s, hz + 0.105 * s)
    parts.append(ear_ring)

    joined = join_objects(parts, "egy_cat")
    cur_h = max(0.01, joined.dimensions.z)
    sc = 0.85 / cur_h
    joined.scale = (sc, sc, sc)
    bpy.ops.object.select_all(action="DESELECT")
    joined.select_set(True)
    bpy.context.view_layer.objects.active = joined
    bpy.ops.object.transform_apply(scale=True)
    return joined


def main() -> None:
    ensure_dirs()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj = build_egy_cat()
    meta = export_asset_pipeline(
        obj,
        asset_id="egy_cat",
        theme_id="egyptian-temple",
        asset_class="statue",
        glb_out_dir=GLB_OUT_DIR,
        proof_out_dir=PROOF_OUT_DIR,
        bake_maps=True,
        closeup_target_offset=(0.0, -0.05, 0.20),
        samples=16,
        reference_notes=[
            "Late Period seated basalt/bronze cats sit upright with alert poised neck and tall ears.",
            "Smooth domed skull, delicate feline muzzle, and inlaid almond gold/turquoise eyes.",
            "Rounded shoulders and haunches blend cleanly into sleek chest and upright spine.",
            "Broad gold and turquoise collar anchors contrast against dark volcanic basalt.",
            "Single gold ring earring sits cleanly on the right ear at 0.85 m total height.",
        ],
    )
    print("EGY_CAT_DONE", meta)


if __name__ == "__main__":
    main()
