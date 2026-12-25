"""Export single-primitive vertex-color-masked B10 avatar GLB parts for runtime mounting.

Each exported GLB (`part_head_male`, `part_head_female`, `part_hand_l`, `part_hand_r`,
`part_shoe`) uses **exactly 1 material / 1 primitive (= 1 draw call)** with a per-vertex
color mask exported in `COLOR_0` (`Col`):
  - RED     (1, 0, 0) = skin (`skinTone`)
  - GREEN   (0, 1, 0) = hair / brows (`hairColor`)
  - BLUE    (0, 0, 1) = eye (`#1B1917`)
  - YELLOW  (1, 1, 0) = lip (warm tint from `skinTone`)
  - MAGENTA (1, 0, 1) = shoe upper (`neutrals.shoe`)
  - CYAN    (0, 1, 1) = shoe sole (`#E2DDD4`)

After glTF export (+Y up, -Z forward), the mesh faces +Z in Three.js bone space.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import bpy

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[2]
sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))
sys.path.insert(0, str(THIS_DIR))

import build_avatars as ba
from phase9_lib.pipeline import _export_glb_meshopt, count_tris
from phase9_lib.recipes import join_objects

OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "avatars"

MASK_MAP = {
    "AV_SKIN": (1.0, 0.0, 0.0, 1.0),
    "AV_HAIR": (0.0, 1.0, 0.0, 1.0),
    "AV_EYE": (0.0, 0.0, 1.0, 1.0),
    "AV_LIP": (1.0, 1.0, 0.0, 1.0),
    "AV_SHOE": (1.0, 0.0, 1.0, 1.0),
    "AV_SOLE": (0.0, 1.0, 1.0, 1.0),
}


def _bake_mask_and_collapse_material(obj: bpy.types.Object) -> None:
    """Writes material-slot mask RGBA to `Col` corner attribute, then collapses to 1 material."""
    me = obj.data
    mat_names = [m.name if m else "AV_SKIN" for m in me.materials]

    if "Col" in me.color_attributes:
        me.color_attributes.remove(me.color_attributes["Col"])
    attr = me.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")

    for poly in me.polygons:
        mname = mat_names[poly.material_index] if poly.material_index < len(mat_names) else "AV_SKIN"
        rgba = MASK_MAP.get(mname, (1.0, 0.0, 0.0, 1.0))
        for li in poly.loop_indices:
            attr.data[li].color = rgba

    # Collapse all slots to ONE shared matte white vertex-color material -> 1 primitive = 1 draw call
    single_mat = bpy.data.materials.get("AV_MASK_SINGLE")
    if single_mat is None:
        single_mat = bpy.data.materials.new("AV_MASK_SINGLE")
        single_mat.use_nodes = True
        single_mat.use_backface_culling = False
        nt = single_mat.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        vcol = nt.nodes.new("ShaderNodeVertexColor")
        vcol.layer_name = "Col"
        bsdf.inputs["Roughness"].default_value = 0.72
        nt.links.new(vcol.outputs["Color"], bsdf.inputs["Base Color"])
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    me.materials.clear()
    me.materials.append(single_mat)
    for poly in me.polygons:
        poly.material_index = 0


def _export_part(obj: bpy.types.Object, out_name: str, max_kb: int = 80) -> dict:
    # Rotate 180 deg around Z in Blender so -Y face points +Y (glTF +Z forward in Three.js)
    obj.rotation_euler.z = 3.141592653589793
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    _bake_mask_and_collapse_material(obj)

    path = OUT_DIR / f"{out_name}.glb"
    tris = count_tris(obj)
    kb, q = _export_glb_meshopt(obj, path, max_kb)
    print(f"PART_DONE {out_name} tris={tris} kb={kb:.1f} prims=1 q={q}")
    return {"id": out_name, "tris": tris, "kb": round(kb, 1), "primitives": 1, "path": f"avatars/{out_name}.glb"}


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    results = []

    for base in ("male", "female"):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        mats = ba._avatar_mats()
        parts = ba.build_head_and_face(0.0, mats, base)
        obj = join_objects(parts, f"av_head_{base}")
        results.append(_export_part(obj, f"part_head_{base}"))

    for side_label, sx in (("l", -1.0), ("r", 1.0)):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        mats = ba._avatar_mats()
        parts = ba.build_hand(f"av_hnd_{side_label}", sx, (0.0, 0.0, 0.0), mats)
        obj = join_objects(parts, f"av_hand_{side_label}")
        results.append(_export_part(obj, f"part_hand_{side_label}"))

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats = ba._avatar_mats()
    parts = ba.build_shoe("av_shoe", 0.0, mats)
    obj = join_objects(parts, "av_shoe")
    results.append(_export_part(obj, "part_shoe"))

    (OUT_DIR / "parts_manifest.json").write_text(json.dumps(results, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
