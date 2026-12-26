"""
B6.2 Greek & Roman Marble Architecture Modules:
`gr_column` (Doric, 20 sharp flutes, entasis, 3 annulets, echinus, abacus),
`gr_frieze` (triglyphs + rosette metopes + guttae),
`gr_pediment` (triangular with akroteria palmettes),
`gr_floor` (60x60 cm marble slabs, 30 cm black meander border, 2 m central mosaic medallion),
`gr_ceiling` (coffered skylight with visible sky gradient).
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

from common import GLB_OUT_DIR, PROOF_OUT_DIR, THEME_ID, ensure_dirs, gr_materials, make_extruded_xz
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, revolve_profile, set_smooth


def build_gr_column() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    # True Greek Doric: no separate base, sits on stylobate slab, 20 sharp arris flutes, entasis, 3 annulets, echinus, abacus
    parts.append(make_beveled_box("grc_stylo", (0.90, 0.90, 0.14), (0.0, 0.0, 0.07), bevel=0.014, segments=1, mat=mats["marble_warm"]))
    mesh = bpy.data.meshes.new("grc_shaft")
    bm = bmesh.new()
    flutes = 20
    segs = flutes * 2
    rings = []
    for ri in range(9):
        t = ri / 8
        z = 0.14 + t * 3.82
        base_r = 0.34 + 0.018 * math.sin(t * math.pi) - 0.082 * (t ** 1.15)
        ring = []
        for si in range(segs):
            ang = (si / segs) * math.tau
            dr = -0.022 if si % 2 == 1 else 0.004
            r = base_r + dr
            ring.append(bm.verts.new((math.cos(ang) * r, math.sin(ang) * r, z)))
        rings.append(ring)
    for ri in range(8):
        for si in range(segs):
            ns = (si + 1) % segs
            bm.faces.new((rings[ri][si], rings[ri][ns], rings[ri + 1][ns], rings[ri + 1][si]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    shaft = bpy.data.objects.new("grc_shaft", mesh)
    bpy.context.scene.collection.objects.link(shaft)
    shaft.data.materials.append(mats["marble_warm"])
    set_smooth(shaft, 28.0)  # Crisp sharp Doric arrises
    parts.append(shaft)

    # 3 crisp annulet rings + flared Doric echinus + thick square abacus
    for ai, az in enumerate((3.96, 4.00, 4.04)):
        parts.append(revolve_profile(f"grc_ann_{ai}", [(0.245, az), (0.278, az + 0.016), (0.245, az + 0.032)], segments=24, mat=mats["bronze"] if ai == 1 else mats["marble_warm"]))
    parts.append(revolve_profile("grc_ech", [(0.258, 4.07), (0.315, 4.16), (0.385, 4.26), (0.415, 4.34), (0.350, 4.36)], segments=24, mat=mats["marble_warm"]))
    parts.append(make_beveled_box("grc_abacus", (0.86, 0.86, 0.24), (0.0, 0.0, 4.48), bevel=0.018, segments=1, mat=mats["marble_warm"]))
    return join_objects(parts, "gr_column")


def build_gr_frieze() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    # 3.0 m frieze bay: architrave, regula/guttae, triglyphs (3 vertical channels), terracotta metopes w/ bronze rosettes
    parts.append(make_beveled_box("grf_arch", (3.0, 0.34, 0.22), (0.0, 0.0, 0.11), bevel=0.008, segments=1, mat=mats["marble_warm"]))
    parts.append(make_beveled_box("grf_taen", (3.0, 0.38, 0.05), (0.0, 0.0, 0.245), bevel=0.006, segments=1, mat=mats["marble_warm"]))
    parts.append(make_beveled_box("grf_back", (3.0, 0.30, 0.44), (0.0, 0.0, 0.49), bevel=0.004, segments=1, mat=mats["terracotta"]))
    for ti in range(3):
        tx = -1.0 + ti * 1.0
        parts.append(make_beveled_box(f"grf_tg_{ti}", (0.34, 0.36, 0.44), (tx, 0.0, 0.49), bevel=0.006, segments=1, mat=mats["marble_warm"]))
        for ch in (-0.09, 0.0, 0.09):
            parts.append(make_beveled_box(f"grf_ch_{ti}_{ch:.2f}", (0.04, 0.375, 0.36), (tx + ch, 0.0, 0.49), bevel=0.0, segments=1, mat=mats["marble_black"]))
        # Guttae pegs beneath each triglyph
        for gx in (-0.12, -0.06, 0.0, 0.06, 0.12):
            parts.append(make_beveled_box(f"grf_gut_{ti}_{gx:.2f}", (0.025, 0.39, 0.03), (tx + gx, 0.0, 0.21), bevel=0.0, segments=1, mat=mats["bronze"]))
    for mi in (-0.5, 0.5):
        # Bronze rosette medallion inside each terracotta metope
        for sy in (-0.16, 0.16):
            ros = revolve_profile(f"grf_ros_{mi}_{sy}", [(0.0, -0.015), (0.11, 0.0), (0.0, 0.022)], segments=12, mat=mats["bronze"])
            ros.rotation_euler.x = math.pi * 0.5
            ros.location = (mi, sy, 0.49)
            parts.append(ros)
    parts.append(make_beveled_box("grf_corn", (3.0, 0.44, 0.10), (0.0, 0.0, 0.76), bevel=0.010, segments=1, mat=mats["marble_warm"]))
    return join_objects(parts, "gr_frieze")


def build_gr_pediment() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    # Classical doorway surround + triangular pediment w/ akroteria palmettes (2.2 m clear opening)
    hw, dh = 1.10, 2.65
    for sx in (-1.0, 1.0):
        parts.append(make_beveled_box(f"grp_j_{sx}", (0.28, 0.44, dh), (sx * (hw + 0.14), 0.0, dh * 0.5), bevel=0.012, segments=1, mat=mats["marble_warm"]))
        parts.append(make_beveled_box(f"grp_jb_{sx}", (0.34, 0.50, 0.20), (sx * (hw + 0.14), 0.0, 0.10), bevel=0.012, segments=1, mat=mats["terracotta"]))
        parts.append(make_beveled_box(f"grp_jc_{sx}", (0.34, 0.50, 0.14), (sx * (hw + 0.14), 0.0, dh - 0.07), bevel=0.010, segments=1, mat=mats["bronze"]))
    parts.append(make_beveled_box("grp_lintel", (2.82, 0.48, 0.26), (0.0, 0.0, dh + 0.13), bevel=0.010, segments=1, mat=mats["marble_warm"]))
    parts.append(make_beveled_box("grp_band", (2.94, 0.54, 0.07), (0.0, 0.0, dh + 0.29), bevel=0.008, segments=1, mat=mats["terracotta"]))
    # Triangular pediment tympanum & raking cornice
    ped_pts = [(-1.58, 0.0), (1.58, 0.0), (0.0, 0.62)]
    parts.append(make_extruded_xz("grp_ped", ped_pts, 0.52, (0.0, 0.0, dh + 0.32), mat=mats["marble_warm"], bevel=0.014))
    tym_pts = [(-1.20, 0.08), (1.20, 0.08), (0.0, 0.46)]
    parts.append(make_extruded_xz("grp_tym", tym_pts, 0.56, (0.0, 0.0, dh + 0.32), mat=mats["terracotta"], bevel=0.008))
    # Akroteria bronze palmette finials at apex and corners
    for ax, az, sc in ((0.0, dh + 0.96, 1.0), (-1.52, dh + 0.36, 0.72), (1.52, dh + 0.36, 0.72)):
        parts.append(revolve_profile(f"grp_ak_{ax:.1f}", [(0.04 * sc, 0.0), (0.09 * sc, 0.12 * sc), (0.03 * sc, 0.26 * sc), (0.0, 0.30 * sc)], segments=10, mat=mats["bronze"]))
        parts[-1].location = (ax, 0.0, az)
    return join_objects(parts, "gr_pediment")


def build_gr_floor() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    # 3.0 x 3.0 m marble slabs (60x60 cm), black Greek key border 30 cm, central 2 m medallion mosaic ring
    parts.append(make_beveled_box("grfl_base", (3.0, 3.0, 0.06), (0.0, 0.0, 0.03), bevel=0.0, segments=1, mat=mats["marble_warm"]))
    for sy in (-1.35, 1.35):
        parts.append(make_beveled_box(f"grfl_by_{sy}", (3.0, 0.30, 0.015), (0.0, sy, 0.064), bevel=0.0, segments=1, mat=mats["marble_black"]))
    for sx in (-1.35, 1.35):
        parts.append(make_beveled_box(f"grfl_bx_{sx}", (0.30, 2.40, 0.015), (sx, 0.0, 0.064), bevel=0.0, segments=1, mat=mats["marble_black"]))
    # Central mosaic medallion ring (terracotta + bronze tesserae rings)
    parts.append(revolve_profile("grfl_med1", [(0.75, 0.064), (1.02, 0.064), (1.02, 0.072), (0.75, 0.072)], segments=28, mat=mats["marble_black"]))
    parts.append(revolve_profile("grfl_med2", [(0.52, 0.065), (0.74, 0.065), (0.74, 0.073), (0.52, 0.073)], segments=28, mat=mats["terracotta"]))
    parts.append(revolve_profile("grfl_med3", [(0.0, 0.074), (0.50, 0.074), (0.50, 0.066), (0.0, 0.066)], segments=24, mat=mats["bronze"]))
    return join_objects(parts, "gr_floor")


def build_gr_ceiling() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    # Coffered skylight ceiling with bright recessed sky glass panes
    parts.append(make_beveled_box("grcl_sky", (3.0, 3.0, 0.06), (0.0, 0.0, 0.22), bevel=0.0, segments=1, mat=mats["sky_pane"]))
    for sx in (-1.38, 0.0, 1.38):
        parts.append(make_beveled_box(f"grcl_bx_{sx}", (0.24, 3.0, 0.20), (sx, 0.0, 0.10), bevel=0.010, segments=1, mat=mats["marble_warm"]))
    for sy in (-1.38, 0.0, 1.38):
        parts.append(make_beveled_box(f"grcl_by_{sy}", (3.0, 0.24, 0.20), (0.0, sy, 0.10), bevel=0.010, segments=1, mat=mats["marble_warm"]))
    for cx in (-0.69, 0.69):
        for cy in (-0.69, 0.69):
            parts.append(make_beveled_box(f"grcl_mx_{cx}_{cy}", (0.05, 1.14, 0.06), (cx, cy, 0.16), bevel=0.004, segments=1, mat=mats["bronze"]))
            parts.append(make_beveled_box(f"grcl_my_{cx}_{cy}", (1.14, 0.05, 0.06), (cx, cy, 0.16), bevel=0.004, segments=1, mat=mats["bronze"]))
    return join_objects(parts, "gr_ceiling")


def main() -> None:
    ensure_dirs()
    specs = [
        ("gr_column", build_gr_column, False, (0.0, 0.0, 1.8)),
        ("gr_frieze", build_gr_frieze, False, (0.0, 0.0, 0.25)),
        ("gr_pediment", build_gr_pediment, False, (0.0, 0.0, 1.35)),
        ("gr_floor", build_gr_floor, False, (0.0, 0.0, 0.0)),
        ("gr_ceiling", build_gr_ceiling, True, (0.0, 0.0, 0.05)),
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
            reference_notes=[f"Greek and Roman Marble B6.2 architecture ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
