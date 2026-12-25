"""
B6.3 Renaissance Palazzo Architecture Modules:
`rp_column` (Corinthian pilaster w/ 2 rows of 8 acanthus leaves + corner volutes),
`rp_vault` (barrel vault, gilt ribs every 1.5 m, painted soft clouds #9FB3BF, rosettes),
`rp_niche` (shell-headed niche 1.4x2.8 m, 13 flutes),
`rp_floor` (diagonal checker marble 50 cm, bordered),
`rp_balustrade` (turned balusters every 18 cm, moulded rail).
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

from common import GLB_OUT_DIR, PROOF_OUT_DIR, THEME_ID, ensure_dirs, rp_materials
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, revolve_profile, set_smooth


def build_rp_column() -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    # Corinthian pilaster/column (4.6 m tall)
    parts.append(make_beveled_box("rpc_plinth", (0.72, 0.72, 0.28), (0.0, 0.0, 0.14), bevel=0.016, segments=1, mat=mats["cream"]))
    parts.append(revolve_profile("rpc_base", [(0.34, 0.28), (0.36, 0.36), (0.28, 0.44), (0.32, 0.50), (0.26, 0.56)], segments=20, mat=mats["cream"]))
    parts.append(revolve_profile("rpc_shaft", [(0.255, 0.56), (0.265, 1.85), (0.222, 3.84)], segments=22, mat=mats["marble_rose"]))
    # Bell capital + two staggered rows of 8 acanthus leaves + 4 corner volutes
    parts.append(revolve_profile("rpc_bell", [(0.225, 3.84), (0.26, 4.02), (0.34, 4.24), (0.36, 4.34)], segments=20, mat=mats["gold"]))
    for row_idx, (rz, rrad, rh, count) in enumerate(((3.88, 0.26, 0.22, 8), (4.06, 0.30, 0.24, 8))):
        for i in range(count):
            ang = ((i + (0.5 if row_idx == 1 else 0.0)) / count) * math.tau
            leaf = make_beveled_box(
                f"rpc_ac_{row_idx}_{i}",
                (0.085, 0.042, rh),
                (math.cos(ang) * rrad, math.sin(ang) * rrad, rz + rh * 0.45),
                bevel=0.012,
                segments=1,
                mat=mats["gold"],
            )
            leaf.rotation_euler.z = ang + math.pi * 0.5
            leaf.rotation_euler.x = -0.22
            parts.append(leaf)
    for sx in (-0.28, 0.28):
        for sy in (-0.28, 0.28):
            parts.append(make_beveled_box(f"rpc_vol_{sx}_{sy}", (0.10, 0.10, 0.10), (sx, sy, 4.30), bevel=0.024, segments=1, mat=mats["gold"]))
    parts.append(make_beveled_box("rpc_abacus", (0.76, 0.76, 0.24), (0.0, 0.0, 4.48), bevel=0.018, segments=1, mat=mats["cream"]))
    return join_objects(parts, "rp_column")


def build_rp_vault() -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    # Barrel vault bay (3.0 x 3.0 m) with gilt transverse ribs & rosettes
    mesh = bpy.data.meshes.new("rpv_shell")
    bm = bmesh.new()
    segs = 14
    rows = 4
    grid = []
    for ri in range(rows + 1):
        y = -1.5 + (ri / rows) * 3.0
        row_v = []
        for si in range(segs + 1):
            ang = (si / segs) * math.pi
            row_v.append(bm.verts.new((math.cos(ang) * 1.5, y, math.sin(ang) * 0.78)))
        grid.append(row_v)
    for ri in range(rows):
        for si in range(segs):
            bm.faces.new((grid[ri][si], grid[ri][si + 1], grid[ri + 1][si + 1], grid[ri + 1][si]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    shell = bpy.data.objects.new("rpv_shell", mesh)
    bpy.context.scene.collection.objects.link(shell)
    shell.data.materials.append(mats["sky_fresco"])
    mod = shell.modifiers.new("Solidify", "SOLIDIFY")
    mod.thickness = 0.06
    set_smooth(shell, 60.0)
    parts.append(shell)
    # Gilt ribs every 1.5 m + crossing rosettes
    for ry in (-1.45, 0.0, 1.45):
        for si in range(segs):
            a0 = (si / segs) * math.pi
            a1 = ((si + 1) / segs) * math.pi
            am = (a0 + a1) * 0.5
            seg = make_beveled_box(f"rpv_r_{ry}_{si}", (0.36, 0.11, 0.075), (math.cos(am) * 1.46, ry, math.sin(am) * 0.74), bevel=0.008, segments=1, mat=mats["gold"])
            seg.rotation_euler.y = math.pi * 0.5 - am
            parts.append(seg)
    parts.append(revolve_profile("rpv_ros", [(0.0, 0.68), (0.14, 0.71), (0.0, 0.75)], segments=12, mat=mats["gold"]))
    return join_objects(parts, "rp_vault")


def build_rp_niche() -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    # Smooth classical semicircular arch doorway (2.2 m clear opening) with moulded archivolts & fluted jambs
    hw, dh = 1.10, 2.38
    for sx in (-1.0, 1.0):
        # Outer moulded cream pilaster + base plinth + capital impost block
        parts.append(make_beveled_box(f"rpn_pb_{sx}", (0.36, 0.48, 0.24), (sx * (hw + 0.16), 0.0, 0.12), bevel=0.014, segments=1, mat=mats["cream"]))
        parts.append(make_beveled_box(f"rpn_j_{sx}", (0.28, 0.42, dh - 0.38), (sx * (hw + 0.15), 0.0, 0.24 + (dh - 0.38) * 0.5), bevel=0.012, segments=1, mat=mats["cream"]))
        parts.append(make_beveled_box(f"rpn_cap_{sx}", (0.38, 0.50, 0.14), (sx * (hw + 0.16), 0.0, dh - 0.07), bevel=0.014, segments=1, mat=mats["gold"]))
        parts.append(make_beveled_box(f"rpn_g_{sx}", (0.055, 0.46, dh - 0.38), (sx * (hw + 0.02), 0.0, 0.24 + (dh - 0.38) * 0.5), bevel=0.008, segments=1, mat=mats["gold"]))
    # Smooth swept arch ring mesh (24 radial segments, beveled cream archivolt + inner gilt fillet)
    for label, rad_in, rad_out, depth, mat in (
        ("rpn_arch", hw + 0.01, hw + 0.29, 0.42, mats["cream"]),
        ("rpn_fillet", hw - 0.01, hw + 0.045, 0.46, mats["gold"]),
    ):
        bm = bmesh.new()
        segs = 24
        hd = depth * 0.5
        rings = []
        for i in range(segs + 1):
            a = (i / segs) * math.pi
            ca, sa = math.cos(a), math.sin(a)
            rx = 1.0
            rz = 0.72
            v0 = bm.verts.new((ca * rad_in * rx, -hd, dh + sa * rad_in * rz))
            v1 = bm.verts.new((ca * rad_out * rx, -hd, dh + sa * rad_out * rz))
            v2 = bm.verts.new((ca * rad_out * rx, hd, dh + sa * rad_out * rz))
            v3 = bm.verts.new((ca * rad_in * rx, hd, dh + sa * rad_in * rz))
            rings.append((v0, v1, v2, v3))
        for i in range(segs):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(4):
                jn = (j + 1) % 4
                bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
        bm.faces.new((rings[0][3], rings[0][2], rings[0][1], rings[0][0]))
        bm.faces.new((rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.008, segments=1, affect="EDGES", clamp_overlap=True)
        m = bpy.data.meshes.new(label)
        bm.to_mesh(m)
        bm.free()
        o = bpy.data.objects.new(label, m)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(mat)
        set_smooth(o, 45.0)
        parts.append(o)
    # 13 slender radiating gilt shell flute ribs along inner arch curve + sculptural keystone
    for i in range(13):
        a = (i + 0.5) / 13 * math.pi
        rib = make_beveled_box(
            f"rpn_fl_{i}",
            (0.036, 0.47, 0.14),
            (math.cos(a) * (hw + 0.14), 0.0, dh + math.sin(a) * (hw + 0.14) * 0.72),
            bevel=0.008,
            segments=1,
            mat=mats["gold"],
        )
        rib.rotation_euler.y = a - math.pi * 0.5
        parts.append(rib)
    parts.append(make_beveled_box("rpn_key", (0.22, 0.52, 0.34), (0.0, 0.0, dh + (hw + 0.15) * 0.72), bevel=0.020, segments=2, mat=mats["gold"]))
    return join_objects(parts, "rp_niche")


def build_rp_floor() -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("rpfl_base", (3.0, 3.0, 0.06), (0.0, 0.0, 0.03), bevel=0.0, segments=1, mat=mats["cream"]))
    # Diagonal checker marble tiles (50 cm) inside terracotta/rose border
    for ix in range(-2, 3):
        for iy in range(-2, 3):
            if (ix + iy) % 2 == 0:
                tile = make_beveled_box(f"rpfl_t_{ix}_{iy}", (0.48, 0.48, 0.014), (ix * 0.52, iy * 0.52, 0.065), bevel=0.003, segments=1, mat=mats["terracotta"])
                tile.rotation_euler.z = math.pi * 0.25
                parts.append(tile)
    for sy in (-1.38, 1.38):
        parts.append(make_beveled_box(f"rpfl_by_{sy}", (3.0, 0.24, 0.018), (0.0, sy, 0.066), bevel=0.0, segments=1, mat=mats["marble_rose"]))
    for sx in (-1.38, 1.38):
        parts.append(make_beveled_box(f"rpfl_bx_{sx}", (0.24, 2.52, 0.018), (sx, 0.0, 0.066), bevel=0.0, segments=1, mat=mats["marble_rose"]))
    return join_objects(parts, "rp_floor")


def build_rp_balustrade() -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("rpb_bot", (1.60, 0.22, 0.12), (0.0, 0.0, 0.06), bevel=0.010, segments=1, mat=mats["cream"]))
    for i in range(7):
        bx = -0.60 + i * 0.20
        prof = [(0.055, 0.12), (0.036, 0.20), (0.065, 0.36), (0.034, 0.56), (0.052, 0.68), (0.055, 0.74)]
        b = revolve_profile(f"rpb_b_{i}", prof, segments=12, mat=mats["marble_white"])
        b.location = (bx, 0.0, 0.0)
        parts.append(b)
    parts.append(make_beveled_box("rpb_rail", (1.60, 0.24, 0.11), (0.0, 0.0, 0.795), bevel=0.016, segments=1, mat=mats["cream"]))
    return join_objects(parts, "rp_balustrade")


def main() -> None:
    ensure_dirs()
    specs = [
        ("rp_column", build_rp_column, False, (0.0, 0.0, 1.8)),
        ("rp_vault", build_rp_vault, True, (0.0, 0.0, 0.2)),
        ("rp_niche", build_rp_niche, False, (0.0, 0.0, 1.2)),
        ("rp_floor", build_rp_floor, False, (0.0, 0.0, 0.0)),
        ("rp_balustrade", build_rp_balustrade, False, (0.0, 0.0, 0.25)),
    ]
    for aid, fn, flip, coff in specs:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        obj = fn()
        meta = export_asset_pipeline(
            obj,
            asset_id=aid,
            theme_id=THEME_ID,
            asset_class="arch",
            glb_out_dir=GLB_OUT_DIR,
            proof_out_dir=PROOF_OUT_DIR,
            bake_maps=True,
            closeup_target_offset=coff,
            samples=16,
            proof_flip_x_180=flip,
            reference_notes=[f"Renaissance Palazzo B6.3 architecture ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
