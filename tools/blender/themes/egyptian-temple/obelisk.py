"""
T-EGY-008 — Egyptian Temple Red Granite Obelisk (`egy_obelisk`).
3.0 m tall:
  - Stepped sandstone & red granite pedestal base with lapis band.
  - Gracefully tapering 4-sided bevelled red granite shaft (`M_GRANITE_RED`).
  - Gleaming gold pyramidion (`M_GOLD`) with collar band.
  - Carved lotus blossom & sun-disc geometric reliefs on all 4 faces (zero fake hieroglyphs).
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

from common import GLB_OUT_DIR, PROOF_OUT_DIR, egy_materials, ensure_dirs, make_extruded_polygon
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import bevel_object, join_objects, make_beveled_box, set_smooth


def _make_tapered_prism(name: str, z0: float, z1: float, hw0: float, hw1: float, mat: bpy.types.Material, bevel: float = 0.012) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    b = [bm.verts.new((-hw0, -hw0, z0)), bm.verts.new((hw0, -hw0, z0)), bm.verts.new((hw0, hw0, z0)), bm.verts.new((-hw0, hw0, z0))]
    t = [bm.verts.new((-hw1, -hw1, z1)), bm.verts.new((hw1, -hw1, z1)), bm.verts.new((hw1, hw1, z1)), bm.verts.new((-hw1, hw1, z1))]
    bm.faces.new(list(reversed(b)))
    bm.faces.new(t)
    for i in range(4):
        ni = (i + 1) % 4
        bm.faces.new((b[i], b[ni], t[ni], t[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    if bevel > 0.0:
        bevel_object(obj, width=bevel, segments=2, angle_deg=30.0)
    set_smooth(obj, 38.0)
    return obj


def _make_pyramidion(name: str, z0: float, height: float, hw: float, mat: bpy.types.Material) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    b = [bm.verts.new((-hw, -hw, z0)), bm.verts.new((hw, -hw, z0)), bm.verts.new((hw, hw, z0)), bm.verts.new((-hw, hw, z0))]
    apex = bm.verts.new((0.0, 0.0, z0 + height))
    bm.faces.new(list(reversed(b)))
    for i in range(4):
        ni = (i + 1) % 4
        bm.faces.new((b[i], b[ni], apex))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    bevel_object(obj, width=0.008, segments=1, angle_deg=28.0)
    set_smooth(obj, 35.0)
    return obj


def build_egy_obelisk() -> bpy.types.Object:
    mats = egy_materials()
    parts: list[bpy.types.Object] = []

    # 1. Stepped sandstone & red granite pedestal (z = 0.0 - 0.56 m)
    parts.append(make_beveled_box("egy_ob_ped_a", (0.76, 0.76, 0.22), (0.0, 0.0, 0.11), bevel=0.018, mat=mats["sandstone_dark"]))
    parts.append(make_beveled_box("egy_ob_ped_band", (0.68, 0.68, 0.05), (0.0, 0.0, 0.245), bevel=0.008, mat=mats["lapis"]))
    parts.append(make_beveled_box("egy_ob_ped_b", (0.64, 0.64, 0.24), (0.0, 0.0, 0.39), bevel=0.016, mat=mats["sandstone"]))
    parts.append(make_beveled_box("egy_ob_ped_cap", (0.58, 0.58, 0.06), (0.0, 0.0, 0.535), bevel=0.010, mat=mats["gold"]))

    # 2. Tapering red granite monolithic shaft (z = 0.56 - 2.60 m)
    parts.append(_make_tapered_prism("egy_ob_shaft", 0.56, 2.60, 0.215, 0.135, mats["granite_red"], bevel=0.014))

    # 3. Gold collar moulding + gleaming pyramidion apex (z = 2.60 - 3.00 m)
    parts.append(_make_tapered_prism("egy_ob_collar", 2.57, 2.63, 0.146, 0.142, mats["gold"], bevel=0.008))
    parts.append(_make_pyramidion("egy_ob_pyr", 2.62, 0.38, 0.136, mats["gold"]))

    # 4. Carved geometric lotus & sun-disc relief motifs on all 4 lower faces (zero fake hieroglyphs)
    lotus_pts = [
        (-0.018, 0.00), (0.018, 0.00), (0.025, 0.06), (0.068, 0.16),
        (0.044, 0.16), (0.028, 0.12), (0.016, 0.20), (0.00, 0.22),
        (-0.016, 0.20), (-0.028, 0.12), (-0.044, 0.16), (-0.068, 0.16),
        (-0.025, 0.06),
    ]
    disc_pts = [(math.cos(a) * 0.042, math.sin(a) * 0.042) for a in (k * math.tau / 16 for k in range(16))]

    for fi in range(4):
        ang = fi * (math.pi * 0.5)
        for z_pos, r_at_z, is_disc in ((0.76, 0.206, False), (1.16, 0.191, True), (1.52, 0.177, False), (1.92, 0.162, True)):
            pts = disc_pts if is_disc else lotus_pts
            rmat = mats["gold"] if is_disc else mats["turquoise"]
            rel = make_extruded_polygon(f"egy_ob_rel_{fi}_{z_pos:.2f}", pts, 0.022, (0.0, 0.0, 0.0), mat=rmat, bevel=0.003)
            rel.rotation_euler.z = ang
            rel.location = (math.sin(ang) * r_at_z, -math.cos(ang) * r_at_z, z_pos)
            parts.append(rel)

    return join_objects(parts, "egy_obelisk")


def main() -> None:
    ensure_dirs()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    obj = build_egy_obelisk()
    meta = export_asset_pipeline(
        obj,
        asset_id="egy_obelisk",
        theme_id="egyptian-temple",
        asset_class="statue",
        glb_out_dir=GLB_OUT_DIR,
        proof_out_dir=PROOF_OUT_DIR,
        bake_maps=True,
        closeup_target_offset=(0.0, 0.0, 0.95),
        samples=16,
        reference_notes=[
            "Classic Aswan red granite obelisk tapers cleanly to a gilded pyramidion apex.",
            "Stepped sandstone pedestal with lapis and gold bands anchors the 3.0 m monolith.",
            "Rhythmic lotus blossom and gold sun-disc reliefs decorate all four faces without text.",
            "Bevelled shaft corners catch soft warm rim highlights under museum lighting.",
            "Balanced silhouette reads unmistakably from 15 m away and in black silhouette.",
        ],
    )
    print("EGY_OBELISK_DONE", meta)


if __name__ == "__main__":
    main()
