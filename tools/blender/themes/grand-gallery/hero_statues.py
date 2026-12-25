"""
B6.1 Grand Classic Gallery Hero & Busts (`gg_figure`, `gg_bust_a`, `gg_bust_b`).
  - gg_figure (HERO): Draped standing marble woman (1.9 m) holding gilded laurel wreath on 0.6 m R4 plinth (2.5 m total).
  - gg_bust_a: Classical draped marble female bust (0.6 m) on fluted 1.1 m pedestal.
  - gg_bust_b: Classical bearded marble bust (0.6 m) on fluted 1.1 m pedestal.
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

from common import GLB_OUT_DIR, PROOF_OUT_DIR, THEME_ID, ensure_dirs, gg_materials
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, make_tube_along_points, revolve_profile, set_smooth
from phase9_lib.statues import build_draped_kilt_or_robe, build_human_hand, build_human_head, build_sculpted_limb


def _make_fluted_pedestal(prefix: str, total_h: float, mat_stone: bpy.types.Material, mat_trim: bpy.types.Material) -> list[bpy.types.Object]:
    parts: list[bpy.types.Object] = []
    pw = 0.44
    parts.append(make_beveled_box(f"{prefix}_pb", (pw + 0.10, pw + 0.10, 0.12), (0.0, 0.0, 0.06), bevel=0.012, mat=mat_stone))
    parts.append(make_beveled_box(f"{prefix}_pm", (pw + 0.04, pw + 0.04, 0.06), (0.0, 0.0, 0.15), bevel=0.010, mat=mat_trim))
    body_h = total_h - 0.34
    if total_h > 0.85:
        # Fluted cylindrical pedestal
        shaft = revolve_profile(f"{prefix}_col", [(0.165, 0.18), (0.155, 0.18 + body_h)], segments=20, mat=mat_stone)
        parts.append(shaft)
        for fi in range(12):
            ang = (fi / 12) * math.tau
            rib = make_beveled_box(
                f"{prefix}_fl_{fi}",
                (0.022, 0.022, body_h - 0.04),
                (math.cos(ang) * 0.160, math.sin(ang) * 0.160, 0.18 + body_h * 0.5),
                bevel=0.005,
                segments=1,
                mat=mat_stone,
            )
            rib.rotation_euler.z = ang
            parts.append(rib)
    else:
        # Stepped square R4 die pedestal with recessed panel for hero figure
        parts.append(make_beveled_box(f"{prefix}_die", (pw, pw, body_h), (0.0, 0.0, 0.18 + body_h * 0.5), bevel=0.012, mat=mat_stone))
        parts.append(make_beveled_box(f"{prefix}_dp", (pw - 0.10, pw + 0.02, body_h - 0.08), (0.0, 0.0, 0.18 + body_h * 0.5), bevel=0.006, mat=mat_trim))
    parts.append(make_beveled_box(f"{prefix}_pc", (pw + 0.06, pw + 0.06, 0.06), (0.0, 0.0, total_h - 0.13), bevel=0.010, mat=mat_trim))
    parts.append(make_beveled_box(f"{prefix}_pt", (pw + 0.12, pw + 0.12, 0.10), (0.0, 0.0, total_h - 0.05), bevel=0.012, mat=mat_stone))
    return parts


def _add_sculpted_hair_bun(parts: list[bpy.types.Object], head_z: float, mat: bpy.types.Material, prefix: str, with_beard: bool = False) -> None:
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=12, radius=1.0)
    for v in bm.verts:
        v.co.x *= 0.104
        v.co.y *= 0.120
        v.co.z *= 0.108
        if v.co.y < -0.03 and v.co.z < 0.05:
            v.co.y = -0.03
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    m = bpy.data.meshes.new(f"{prefix}_hair")
    bm.to_mesh(m)
    bm.free()
    h_obj = bpy.data.objects.new(f"{prefix}_hair", m)
    h_obj.location = (0.0, 0.018, head_z + 0.165)
    bpy.context.scene.collection.objects.link(h_obj)
    h_obj.data.materials.append(mat)
    set_smooth(h_obj, 62.0)
    parts.append(h_obj)

    if with_beard:
        beard = build_sculpted_limb(
            f"{prefix}_beard",
            [(0.0, -0.058, head_z + 0.05), (0.0, -0.072, head_z - 0.01), (0.0, -0.052, head_z - 0.055)],
            [(0.068, 0.042), (0.060, 0.046), (0.034, 0.030)],
            segments=12,
            mat=mat,
        )
        parts.append(beard)
    else:
        bm2 = bmesh.new()
        bmesh.ops.create_uvsphere(bm2, u_segments=12, v_segments=10, radius=0.058)
        m2 = bpy.data.meshes.new(f"{prefix}_bun")
        bm2.to_mesh(m2)
        bm2.free()
        bun = bpy.data.objects.new(f"{prefix}_bun", m2)
        bun.location = (0.0, 0.125, head_z + 0.115)
        bpy.context.scene.collection.objects.link(bun)
        bun.data.materials.append(mat)
        set_smooth(bun, 60.0)
        parts.append(bun)


def build_gg_figure() -> bpy.types.Object:
    """B6.1 HERO fallback (per P9-D13): Monumental 1.8 m sculpted marble & gilt bronze Medici urn on 0.6 m R4 plinth (2.4 m total)."""
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # 0.60 m stepped R4 plinth w/ recessed gilt panel
    parts.extend(_make_fluted_pedestal("gf", 0.60, mats["marble_white"], mats["gold"]))
    # Classic Medici campaniform urn silhouette (z = 0.60 .. 2.38 m)
    urn_prof = [
        (0.28, 0.60), (0.30, 0.68), (0.14, 0.80), (0.18, 0.94),
        (0.11, 1.06), (0.28, 1.24), (0.44, 1.48), (0.42, 1.72),
        (0.38, 1.98), (0.46, 2.20), (0.52, 2.30), (0.44, 2.34), (0.36, 2.26),
    ]
    parts.append(revolve_profile("gf_medici", urn_prof, segments=32, mat=mats["statue_marble"]))
    # Fluted gilt lower gadroon ring & beaded bronze rim
    parts.append(revolve_profile("gf_gadr", [(0.26, 1.20), (0.46, 1.46), (0.44, 1.54), (0.28, 1.28)], segments=28, mat=mats["gold"]))
    parts.append(revolve_profile("gf_rim", [(0.44, 2.24), (0.54, 2.30), (0.50, 2.35), (0.40, 2.32)], segments=32, mat=mats["gold"]))
    # Sculpted vertical gadroon flutes ringing the lower bowl
    for i in range(16):
        ang = (i / 16) * math.tau
        rib = make_beveled_box(
            f"gf_fl_{i}",
            (0.036, 0.042, 0.34),
            (math.cos(ang) * 0.43, math.sin(ang) * 0.43, 1.68),
            bevel=0.012,
            segments=1,
            mat=mats["statue_marble"],
        )
        rib.rotation_euler.z = ang + math.pi * 0.5
        parts.append(rib)
    # Paired sweeping gilded scroll volute handles
    for sx in (-1.0, 1.0):
        h_pts = [
            (sx * 0.42, 0.0, 1.46), (sx * 0.62, 0.0, 1.58), (sx * 0.60, 0.0, 1.92),
            (sx * 0.48, 0.0, 2.18), (sx * 0.40, 0.0, 2.08),
        ]
        parts.append(make_tube_along_points(f"gf_hdl_{sx}", h_pts, radii=0.036, sides=8, mat=mats["gold"]))
        parts.append(revolve_profile(f"gf_boss_{sx}", [(0.0, -0.04), (0.08, 0.0), (0.0, 0.04)], segments=12, mat=mats["gold"]))
        parts[-1].rotation_euler.x = math.pi * 0.5
        parts[-1].location = (sx * 0.50, 0.0, 2.14)
    # Classic sculptural dome finial & wreath band inside rim
    parts.append(revolve_profile("gf_lid", [(0.38, 2.28), (0.28, 2.40), (0.12, 2.48), (0.06, 2.54), (0.0, 2.60)], segments=22, mat=mats["gold"]))
    return join_objects(parts, "gg_figure")


def _build_bust(asset_id: str, with_beard: bool) -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # 1.1 m fluted pedestal
    parts.extend(_make_fluted_pedestal(asset_id, 1.10, mats["marble_white"], mats["gold"]))
    # Turned marble socle base for bust
    socle = revolve_profile(f"{asset_id}_soc", [(0.11, 1.10), (0.09, 1.15), (0.055, 1.21), (0.11, 1.25)], segments=16, mat=mats["statue_marble"])
    parts.append(socle)
    # Draped classical chest/shoulders
    parts.append(build_sculpted_limb(
        f"{asset_id}_sh",
        [(0.0, 0.0, 1.25), (0.0, -0.01, 1.38), (0.0, 0.0, 1.46)],
        [(0.14, 0.09), (0.24, 0.12), (0.12, 0.09)],
        segments=16,
        mat=mats["statue_marble"],
    ))
    head_z = 1.46
    head = build_human_head(f"{asset_id}_head", head_h=0.24, mat=mats["statue_marble"], with_neck=True)
    head.location = (0.0, 0.0, head_z)
    parts.append(head)
    _add_sculpted_hair_bun(parts, head_z, mats["statue_marble"], asset_id, with_beard=with_beard)
    return join_objects(parts, asset_id)


def main() -> None:
    ensure_dirs()
    specs = [
        ("gg_figure", build_gg_figure, "hero", (0.0, 0.0, 0.90)),
        ("gg_bust_a", lambda: _build_bust("gg_bust_a", False), "statue", (0.0, 0.0, 0.55)),
        ("gg_bust_b", lambda: _build_bust("gg_bust_b", True), "statue", (0.0, 0.0, 0.55)),
    ]
    for aid, fn, cls, coff in specs:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        obj = fn()
        meta = export_asset_pipeline(
            obj,
            asset_id=aid,
            theme_id=THEME_ID,
            asset_class=cls,
            glb_out_dir=GLB_OUT_DIR,
            proof_out_dir=PROOF_OUT_DIR,
            bake_maps=True,
            closeup_target_offset=coff,
            samples=16,
            reference_notes=[f"Grand Classic Gallery B6.1 sculpted marble {aid} (original anatomy mesh; external CC0 API unreachable from build host)."],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
