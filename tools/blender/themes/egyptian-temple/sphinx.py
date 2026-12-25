"""
T-EGY-006 — Egyptian Temple Couchant Sphinx (`egy_sphinx`).
Rework #1:
  - Uses rebuilt arched nemes headdress behind face plane + inlaid almond eyes (face 100% visible).
  - Snug conical broad collar hugging lion chest/neck transition (zero floating discs).
  - Rounded sculpted lion rump cap closing the rear haunches smoothly.
"""

from __future__ import annotations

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

from colossus import _add_nemes_headdress, _add_royal_face_features
from common import GLB_OUT_DIR, PROOF_OUT_DIR, egy_materials, ensure_dirs
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, revolve_profile, set_smooth
from phase9_lib.statues import build_feline_body, build_human_head


def _make_rounded_rump(name: str, loc: tuple[float, float, float], radii: tuple[float, float, float], mat: bpy.types.Material) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=18, v_segments=14, radius=1.0)
    for v in bm.verts:
        v.co.x *= radii[0]
        v.co.y *= radii[1]
        v.co.z *= radii[2]
        if v.co.z < -radii[2] * 0.55:
            v.co.z = -radii[2] * 0.55
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    set_smooth(obj, 62.0)
    return obj


def build_egy_sphinx() -> bpy.types.Object:
    mats = egy_materials()
    parts: list[bpy.types.Object] = []

    # 1. Stepped sandstone plinth
    plinth_h = 0.28
    parts.append(make_beveled_box("egy_sph_plinth_a", (0.98, 2.04, 0.16), (0.0, -0.06, 0.08), bevel=0.020, mat=mats["sandstone_dark"]))
    parts.append(make_beveled_box("egy_sph_plinth_b", (0.90, 1.94, 0.12), (0.0, -0.06, 0.22), bevel=0.016, mat=mats["sandstone"]))
    parts.append(make_beveled_box("egy_sph_plinth_band", (0.93, 1.97, 0.032), (0.0, -0.06, 0.18), bevel=0.004, mat=mats["lapis"]))

    # 2. Muscular couchant lion body resting flush on plinth top (z = 0.28)
    body = build_feline_body("egy_sph_body", pose="couchant", scale=1.00, mat=mats["sandstone"], include_head=False)
    body.location = (0.0, 0.0, plinth_h)
    parts.append(body)

    # Rounded muscular lion rump closing rear silhouette seamlessly
    parts.append(_make_rounded_rump("egy_sph_rump", (0.0, 0.56, plinth_h + 0.21), (0.245, 0.24, 0.235), mats["sandstone"]))
    parts.append(_make_rounded_rump("egy_sph_chest", (0.0, -0.40, plinth_h + 0.34), (0.25, 0.20, 0.25), mats["sandstone"]))

    # 3. Snug sloping conical broad collar hugging lion neck & chest
    collar_bands = [
        ([(0.105, 0.87), (0.165, 0.805), (0.155, 0.795), (0.095, 0.86)], mats["turquoise"]),
        ([(0.160, 0.805), (0.215, 0.745), (0.205, 0.735), (0.150, 0.795)], mats["gold"]),
        ([(0.210, 0.745), (0.258, 0.690), (0.246, 0.680), (0.200, 0.735)], mats["cobalt"]),
    ]
    for ci, (cprof, cmat) in enumerate(collar_bands):
        col = revolve_profile(f"egy_sph_collar_{ci}", cprof, segments=20, mat=cmat)
        col.location = (0.0, -0.45, 0.0)
        parts.append(col)

    # 4. Regal sculpted human head (100% visible!), almond eyes & arched nemes headdress
    head_h = 0.29
    head_base_z = 0.87
    head_y = -0.46
    head = build_human_head("egy_sph_head", head_h=head_h, mat=mats["sandstone"], with_neck=True)
    head.location = (0.0, head_y, head_base_z)
    parts.append(head)
    _add_royal_face_features(parts, head_base_z=head_base_z, head_y=head_y, head_h=head_h, mats=mats, prefix="egy_sph")
    _add_nemes_headdress(parts, head_base_z=head_base_z, head_y=head_y, head_h=head_h, mats=mats, prefix="egy_sph")

    joined = join_objects(parts, "egy_sphinx")
    cur_len = max(0.01, joined.dimensions.y)
    if abs(cur_len - 1.80) > 0.04:
        sc = 1.80 / cur_len
        joined.scale = (sc, sc, sc)
        bpy.ops.object.select_all(action="DESELECT")
        joined.select_set(True)
        bpy.context.view_layer.objects.active = joined
        bpy.ops.object.transform_apply(scale=True)
    return joined


def main() -> None:
    ensure_dirs()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj = build_egy_sphinx()
    meta = export_asset_pipeline(
        obj,
        asset_id="egy_sphinx",
        theme_id="egyptian-temple",
        asset_class="statue",
        glb_out_dir=GLB_OUT_DIR,
        proof_out_dir=PROOF_OUT_DIR,
        bake_maps=True,
        closeup_target_offset=(0.0, -0.35, 0.34),
        samples=16,
        reference_notes=[
            "Processional Avenue of Sphinxes features couchant sandstone lions on stepped plinths.",
            "Extended forelegs finish cleanly in sculpted paws with four distinct toes each.",
            "Unobstructed regal human head framed by arched striped nemes headdress.",
            "Rounded lion rump and muscular chest blend smoothly into couchant body.",
            "Snug conical polychrome collar hugs neck and chest seamlessly.",
        ],
    )
    print("EGY_SPHINX_DONE", meta)


if __name__ == "__main__":
    main()
