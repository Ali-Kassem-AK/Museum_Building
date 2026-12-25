"""
B6.1 Grand Classic Gallery Architecture Modules (`gg_wall`, `gg_cornice`, `gg_ceiling`,
`gg_floor`, `gg_column`, `gg_door`).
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

from common import GLB_OUT_DIR, PROOF_OUT_DIR, THEME_ID, ensure_dirs, gg_materials, make_extruded_xz
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, make_tube_along_points, revolve_profile, set_smooth


def build_gg_wall() -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # 3.0 m x 4.6 m bay: cream wainscot to 1.0 m with 3 raised fielded panels, dado rail, sage plaster, gilt rail 3.4 m
    parts.append(make_beveled_box("gw_base", (3.0, 0.24, 0.16), (0.0, 0.0, 0.08), bevel=0.008, segments=1, mat=mats["cream"]))
    parts.append(make_beveled_box("gw_wainscot", (3.0, 0.20, 0.84), (0.0, 0.0, 0.58), bevel=0.004, segments=1, mat=mats["cream"]))
    for i in range(3):
        px = -1.0 + i * 1.0
        parts.append(make_beveled_box(f"gw_pm_{i}", (0.82, 0.23, 0.62), (px, 0.0, 0.58), bevel=0.010, segments=1, mat=mats["cream_soft"]))
        parts.append(make_beveled_box(f"gw_pf_{i}", (0.68, 0.25, 0.48), (px, 0.0, 0.58), bevel=0.014, segments=1, mat=mats["cream"]))
    parts.append(make_beveled_box("gw_dado", (3.0, 0.27, 0.09), (0.0, 0.0, 1.02), bevel=0.012, segments=1, mat=mats["cream"]))
    parts.append(make_beveled_box("gw_sage", (3.0, 0.18, 3.16), (0.0, 0.0, 2.64), bevel=0.004, segments=1, mat=mats["sage"]))
    parts.append(make_beveled_box("gw_picrail", (3.0, 0.23, 0.065), (0.0, 0.0, 3.40), bevel=0.010, segments=1, mat=mats["gold"]))
    parts.append(make_beveled_box("gw_frieze", (3.0, 0.21, 0.38), (0.0, 0.0, 4.41), bevel=0.004, segments=1, mat=mats["cream_soft"]))
    return join_objects(parts, "gg_wall")


def build_gg_cornice() -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # 1.0 m straight cornice with dentil blocks (6x8 cm every 10 cm) & egg-and-dart band
    parts.append(make_beveled_box("gc_bot", (1.0, 0.12, 0.05), (0.0, -0.02, 0.025), bevel=0.006, segments=1, mat=mats["cream"]))
    for i in range(10):
        dx = -0.45 + i * 0.10
        parts.append(make_beveled_box(f"gc_dent_{i}", (0.06, 0.14, 0.08), (dx, -0.04, 0.09), bevel=0.005, segments=1, mat=mats["cream_soft"]))
    parts.append(make_beveled_box("gc_mid", (1.0, 0.19, 0.055), (0.0, -0.06, 0.155), bevel=0.008, segments=1, mat=mats["gold"]))
    for i in range(8):
        ex = -0.44 + i * 0.125
        parts.append(make_beveled_box(f"gc_egg_{i}", (0.055, 0.21, 0.055), (ex, -0.075, 0.21), bevel=0.014, segments=1, mat=mats["cream"]))
    parts.append(make_beveled_box("gc_crown", (1.0, 0.28, 0.085), (0.0, -0.10, 0.275), bevel=0.012, segments=1, mat=mats["cream_soft"]))
    return join_objects(parts, "gg_cornice")


def build_gg_ceiling() -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # 3.0 x 3.0 m module divided into 2x2 coffers (1.5 m), 2-step recess, 12-leaf acanthus rosette
    parts.append(make_beveled_box("gcl_slab", (3.0, 3.0, 0.10), (0.0, 0.0, 0.20), bevel=0.0, segments=1, mat=mats["cream_soft"]))
    for sx in (-1.40, 0.0, 1.40):
        parts.append(make_beveled_box(f"gcl_bx_{sx}", (0.20, 3.0, 0.18), (sx, 0.0, 0.09), bevel=0.010, segments=1, mat=mats["cream"]))
    for sy in (-1.40, 0.0, 1.40):
        parts.append(make_beveled_box(f"gcl_by_{sy}", (3.0, 0.20, 0.18), (0.0, sy, 0.09), bevel=0.010, segments=1, mat=mats["cream"]))
    for cx in (-0.70, 0.70):
        for cy in (-0.70, 0.70):
            # Step 2 bevelled frame inside coffer
            parts.append(make_beveled_box(f"gcl_s2t_{cx}_{cy}", (1.16, 0.12, 0.07), (cx, cy + 0.52, 0.12), bevel=0.008, segments=1, mat=mats["gold"]))
            parts.append(make_beveled_box(f"gcl_s2b_{cx}_{cy}", (1.16, 0.12, 0.07), (cx, cy - 0.52, 0.12), bevel=0.008, segments=1, mat=mats["gold"]))
            parts.append(make_beveled_box(f"gcl_s2l_{cx}_{cy}", (0.12, 0.92, 0.07), (cx - 0.52, cy, 0.12), bevel=0.008, segments=1, mat=mats["gold"]))
            parts.append(make_beveled_box(f"gcl_s2r_{cx}_{cy}", (0.12, 0.92, 0.07), (cx + 0.52, cy, 0.12), bevel=0.008, segments=1, mat=mats["gold"]))
            # Center 12-petal gilded rosette boss
            boss = revolve_profile(f"gcl_rb_{cx}_{cy}", [(0.0, 0.10), (0.08, 0.085), (0.10, 0.13), (0.0, 0.145)], segments=12, mat=mats["gold"], cap_bottom=True)
            boss.location = (cx, cy, 0.0)
            parts.append(boss)
            for li in range(8):
                ang = (li / 8) * math.tau
                leaf = make_beveled_box(
                    f"gcl_lf_{cx}_{cy}_{li}",
                    (0.14, 0.048, 0.032),
                    (cx + math.cos(ang) * 0.16, cy + math.sin(ang) * 0.16, 0.132),
                    bevel=0.008,
                    segments=1,
                    mat=mats["gold"],
                )
                leaf.rotation_euler.z = ang
                parts.append(leaf)
    return join_objects(parts, "gg_ceiling")


def build_gg_floor() -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # 3.0 x 3.0 m herringbone oak planks + 40 cm walnut border + 1 cm brass inlay line
    parts.append(make_beveled_box("gfl_sub", (3.0, 3.0, 0.06), (0.0, 0.0, 0.03), bevel=0.0, segments=1, mat=mats["oak"]))
    # Raised herringbone chamfered oak strips inside border
    for row in range(-2, 3):
        for col in range(-2, 3):
            cx = col * 0.44
            cy = row * 0.44
            p1 = make_beveled_box(f"gfl_h1_{row}_{col}", (0.36, 0.095, 0.012), (cx - 0.06, cy, 0.064), bevel=0.003, segments=1, mat=mats["oak"])
            p1.rotation_euler.z = math.pi * 0.25
            parts.append(p1)
            p2 = make_beveled_box(f"gfl_h2_{row}_{col}", (0.36, 0.095, 0.012), (cx + 0.16, cy + 0.06, 0.064), bevel=0.003, segments=1, mat=mats["oak"])
            p2.rotation_euler.z = -math.pi * 0.25
            parts.append(p2)
    # 40 cm walnut border framing outer perimeter + crisp 1.8 cm brass inlay band
    for sy in (-1.30, 1.30):
        parts.append(make_beveled_box(f"gfl_wb_{sy}", (3.0, 0.40, 0.018), (0.0, sy, 0.066), bevel=0.003, segments=1, mat=mats["walnut"]))
        parts.append(make_beveled_box(f"gfl_br_{sy}", (2.24, 0.022, 0.021), (0.0, sy * 0.84, 0.068), bevel=0.0, segments=1, mat=mats["brass"]))
    for sx in (-1.30, 1.30):
        parts.append(make_beveled_box(f"gfl_wx_{sx}", (0.40, 2.20, 0.018), (sx, 0.0, 0.066), bevel=0.003, segments=1, mat=mats["walnut"]))
        parts.append(make_beveled_box(f"gfl_bx_{sx}", (0.022, 2.24, 0.021), (sx * 0.84, 0.0, 0.068), bevel=0.0, segments=1, mat=mats["brass"]))
    return join_objects(parts, "gg_floor")


def _ionic_volute_spiral(name: str, cx: float, cy: float, cz: float, sign_x: float, mat: bpy.types.Material) -> bpy.types.Object:
    pts = []
    turns = 2.25
    steps = 16
    for i in range(steps):
        t = i / (steps - 1)
        ang = t * turns * math.tau
        r = 0.095 * (1.0 - 0.78 * t)
        pts.append((cx + sign_x * (0.14 + math.cos(ang) * r), cy - t * 0.018, cz + math.sin(ang) * r))
    return make_tube_along_points(name, pts, radii=0.020, sides=8, mat=mat, use_nurbs=True)


def build_gg_column() -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # Ionic pilaster/column R1 (4.6 m tall): plinth + Attic torus/scotia base + fluted shaft + egg-and-dart echinus + spiral volutes + abacus
    parts.append(make_beveled_box("gcol_plinth", (0.72, 0.72, 0.28), (0.0, 0.0, 0.14), bevel=0.016, segments=1, mat=mats["cream"]))
    base_prof = [(0.34, 0.28), (0.36, 0.34), (0.30, 0.40), (0.28, 0.45), (0.32, 0.50), (0.27, 0.56)]
    parts.append(revolve_profile("gcol_base", base_prof, segments=20, mat=mats["cream_soft"]))

    # Fluted Ionic shaft with subtle entasis (z = 0.56 - 4.02 m)
    mesh = bpy.data.meshes.new("gcol_shaft")
    bm = bmesh.new()
    flutes = 16
    segs = flutes * 2
    rings = []
    for ri in range(9):
        t = ri / 8
        z = 0.56 + t * 3.46
        base_r = 0.260 + 0.012 * math.sin(t * math.pi) - 0.036 * (t ** 1.2)
        ring = []
        for si in range(segs):
            ang = (si / segs) * math.tau
            dr = -0.014 if si % 2 == 1 else 0.008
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
    shaft = bpy.data.objects.new("gcol_shaft", mesh)
    bpy.context.scene.collection.objects.link(shaft)
    shaft.data.materials.append(mats["cream"])
    set_smooth(shaft, 45.0)
    parts.append(shaft)

    # Astragal collar & egg-and-dart gilded echinus
    parts.append(revolve_profile("gcol_astr", [(0.225, 3.98), (0.258, 4.02), (0.225, 4.06)], segments=18, mat=mats["gold"]))
    parts.append(revolve_profile("gcol_ech", [(0.225, 4.06), (0.310, 4.18), (0.335, 4.28), (0.280, 4.30)], segments=20, mat=mats["gold"]))
    # Ionic volute cushion & 4 paired 2.25-turn spiral volutes (front/back)
    parts.append(make_beveled_box("gcol_vcush", (0.70, 0.44, 0.14), (0.0, 0.0, 4.28), bevel=0.025, segments=1, mat=mats["cream_soft"]))
    for sy in (-0.23, 0.23):
        parts.append(_ionic_volute_spiral(f"gcol_vl_{sy}", -0.20, sy, 4.25, -1.0, mats["gold"]))
        parts.append(_ionic_volute_spiral(f"gcol_vr_{sy}", 0.20, sy, 4.25, 1.0, mats["gold"]))
    parts.append(make_beveled_box("gcol_abacus", (0.72, 0.62, 0.22), (0.0, 0.0, 4.49), bevel=0.018, segments=1, mat=mats["cream"]))
    return join_objects(parts, "gg_column")


def build_gg_door() -> bpy.types.Object:
    mats = gg_materials()
    parts: list[bpy.types.Object] = []
    # 2.4 x 3.2 m opening: 3-fascia architrave, walnut inner jambs, gilt bead, console brackets & triangular pediment
    hw = 1.15
    dh = 2.75
    for sx in (-1.0, 1.0):
        # Outer 3-fascia cream architrave
        parts.append(make_beveled_box(f"gd_f1_{sx}", (0.14, 0.40, dh), (sx * (hw + 0.07), 0.0, dh * 0.5), bevel=0.008, segments=1, mat=mats["cream"]))
        parts.append(make_beveled_box(f"gd_f2_{sx}", (0.12, 0.46, dh + 0.10), (sx * (hw + 0.19), 0.0, (dh + 0.10) * 0.5), bevel=0.008, segments=1, mat=mats["cream_soft"]))
        parts.append(make_beveled_box(f"gd_f3_{sx}", (0.06, 0.50, dh + 0.14), (sx * (hw + 0.27), 0.0, (dh + 0.14) * 0.5), bevel=0.008, segments=1, mat=mats["gold"]))
        parts.append(make_beveled_box(f"gd_pl_{sx}", (0.34, 0.52, 0.22), (sx * (hw + 0.17), 0.0, 0.11), bevel=0.010, segments=1, mat=mats["walnut"]))
        # S-scroll console brackets flanking lintel
        parts.append(make_beveled_box(f"gd_cb_{sx}", (0.14, 0.58, 0.36), (sx * (hw + 0.22), 0.0, dh + 0.28), bevel=0.022, segments=1, mat=mats["cream_soft"]))
        parts.append(make_beveled_box(f"gd_cg_{sx}", (0.15, 0.60, 0.05), (sx * (hw + 0.22), 0.0, dh + 0.10), bevel=0.008, segments=1, mat=mats["gold"]))

    # 3-fascia horizontal lintel + cornice shelf
    parts.append(make_beveled_box("gd_lt1", (2.82, 0.44, 0.18), (0.0, 0.0, dh + 0.09), bevel=0.008, segments=1, mat=mats["cream"]))
    parts.append(make_beveled_box("gd_lt2", (2.94, 0.52, 0.16), (0.0, 0.0, dh + 0.26), bevel=0.010, segments=1, mat=mats["cream_soft"]))
    parts.append(make_beveled_box("gd_ltg", (2.98, 0.54, 0.045), (0.0, 0.0, dh + 0.36), bevel=0.008, segments=1, mat=mats["gold"]))
    parts.append(make_beveled_box("gd_shelf", (3.24, 0.64, 0.10), (0.0, 0.0, dh + 0.43), bevel=0.012, segments=1, mat=mats["cream"]))

    # Classical triangular pediment (both front & back relief depth)
    ped_pts = [(-1.58, 0.0), (1.58, 0.0), (0.0, 0.46)]
    parts.append(make_extruded_xz("gd_ped", ped_pts, 0.56, (0.0, 0.0, dh + 0.48), mat=mats["cream_soft"], bevel=0.012))
    # Inner gilt tympanum triangle
    tym_pts = [(-1.12, 0.06), (1.12, 0.06), (0.0, 0.35)]
    parts.append(make_extruded_xz("gd_tym", tym_pts, 0.60, (0.0, 0.0, dh + 0.48), mat=mats["sage"], bevel=0.008))
    # Center gilt crest medallion
    med = revolve_profile("gd_med", [(0.0, -0.02), (0.09, 0.0), (0.0, 0.03)], segments=12, mat=mats["gold"])
    med.rotation_euler.x = math.pi * 0.5
    med.location = (0.0, -0.31, dh + 0.64)
    parts.append(med)
    med_b = med.copy()
    med_b.data = med.data.copy()
    med_b.location = (0.0, 0.31, dh + 0.64)
    bpy.context.scene.collection.objects.link(med_b)
    parts.append(med_b)
    return join_objects(parts, "gg_door")


def main() -> None:
    ensure_dirs()
    specs = [
        ("gg_wall", build_gg_wall, False, (0.0, 0.0, 0.4)),
        ("gg_cornice", build_gg_cornice, False, (0.0, 0.0, 0.05)),
        ("gg_ceiling", build_gg_ceiling, True, (0.0, 0.0, 0.05)),
        ("gg_floor", build_gg_floor, False, (0.0, 0.0, 0.0)),
        ("gg_column", build_gg_column, False, (0.0, 0.0, 1.8)),
        ("gg_door", build_gg_door, False, (0.0, 0.0, 1.3)),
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
            reference_notes=[f"Grand Classic Gallery B6.1 architectural module ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
