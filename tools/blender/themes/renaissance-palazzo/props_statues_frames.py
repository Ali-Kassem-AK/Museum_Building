"""
B6.3 Renaissance Palazzo Hero, Statues, Furniture, Props & Frames:
  - rp_figure (HERO fallback per B6.3: 2.2 m tiered bronze palazzo candelabrum on rose marble plinth)
  - rp_lion_l / rp_lion_r (recumbent stone lions 1.1 m with layered mane)
  - rp_cassone (carved walnut chest 1.5 m, gilt relief panels, claw feet, iron lock)
  - rp_chair (X-frame folding Savonarola chair w/ green velvet seat)
  - rp_candelabrum (bronze 1.7 m, 6 arms, wax drips, flame tips)
  - rp_globe (brass armillary sphere on turned walnut stand)
  - rp_majolica (cobalt & gold painted Renaissance apothecary jar)
  - rp_rug (fringed medallion-pattern rug)
  - rp_frame_1..3 (deep carved gilt, tabernacle pediment, ebony ripple)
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

from common import GLB_OUT_DIR, PROOF_OUT_DIR, THEME_ID, ensure_dirs, make_extruded_xz, rp_materials
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, make_tube_along_points, revolve_profile, set_smooth
from phase9_lib.statues import build_sculpted_limb


def build_rp_figure() -> bpy.types.Object:
    """HERO fallback (B6.3): 2.2 m tiered Renaissance bronze & gilt candelabrum on rose marble plinth."""
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    # Stepped rose marble plinth
    parts.append(make_beveled_box("rpf_pb", (0.78, 0.78, 0.14), (0.0, 0.0, 0.07), bevel=0.014, mat=mats["marble_rose"]))
    parts.append(make_beveled_box("rpf_pd", (0.62, 0.62, 0.34), (0.0, 0.0, 0.31), bevel=0.012, mat=mats["cream"]))
    parts.append(make_beveled_box("rpf_pt", (0.70, 0.70, 0.08), (0.0, 0.0, 0.52), bevel=0.012, mat=mats["marble_rose"]))
    # Smoothly turned Renaissance bronze tiered baluster rising to 2.22 m with decorative knops
    prof = [
        (0.26, 0.56), (0.24, 0.62), (0.14, 0.70), (0.09, 0.78), (0.14, 0.86),
        (0.18, 0.94), (0.14, 1.02), (0.08, 1.12), (0.11, 1.22), (0.14, 1.32),
        (0.10, 1.42), (0.075, 1.56), (0.115, 1.66), (0.10, 1.76), (0.06, 1.92),
        (0.085, 2.04), (0.04, 2.14), (0.022, 2.18),
    ]
    parts.append(revolve_profile("rpf_stem", prof, segments=28, mat=mats["bronze"]))
    for ring_z, ring_r in ((0.64, 0.25), (0.94, 0.195), (1.32, 0.155), (1.68, 0.128), (2.04, 0.096)):
        parts.append(revolve_profile(f"rpf_kr_{ring_z:.2f}", [(ring_r * 0.88, ring_z - 0.022), (ring_r, ring_z), (ring_r * 0.88, ring_z + 0.022)], segments=24, mat=mats["gold"]))
    # Two tiers of curved brass branches + candles + warm flames
    for tier_z, reach, cnt in ((1.34, 0.44, 6), (1.76, 0.32, 4)):
        for i in range(cnt):
            ang = (i / cnt) * math.tau + (0.35 if cnt == 4 else 0.0)
            ca, sa = math.cos(ang), math.sin(ang)
            parts.append(make_tube_along_points(
                f"rpf_a_{tier_z:.1f}_{i}",
                [(ca * 0.10, sa * 0.10, tier_z - 0.04), (ca * reach * 0.6, sa * reach * 0.6, tier_z - 0.08), (ca * reach, sa * reach, tier_z + 0.08)],
                radii=0.018,
                sides=6,
                mat=mats["gold"],
            ))
            cup = revolve_profile(f"rpf_c_{tier_z:.1f}_{i}", [(0.02, tier_z + 0.06), (0.06, tier_z + 0.10), (0.025, tier_z + 0.11)], segments=10, mat=mats["gold"])
            cup.location = (ca * reach, sa * reach, 0.0)
            parts.append(cup)
            fl = revolve_profile(f"rpf_fl_{tier_z:.1f}_{i}", [(0.0, tier_z + 0.18), (0.022, tier_z + 0.22), (0.0, tier_z + 0.27)], segments=8, mat=mats["flame"])
            fl.location = (ca * reach, sa * reach, 0.0)
            parts.append(fl)
    top_fl = revolve_profile("rpf_top", [(0.0, 2.16), (0.032, 2.22), (0.0, 2.30)], segments=10, mat=mats["flame"])
    parts.append(top_fl)
    return join_objects(parts, "rp_figure")


def build_rp_lion(side: str = "l") -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    # Stepped classical marble plinth
    parts.append(make_beveled_box(f"rpl_p_{side}", (0.62, 1.24, 0.12), (0.0, 0.0, 0.06), bevel=0.014, mat=mats["cream"]))
    parts.append(make_beveled_box(f"rpl_pt_{side}", (0.56, 1.18, 0.045), (0.0, 0.0, 0.14), bevel=0.008, mat=mats["marble_rose"]))
    # Sculpted recumbent feline spine (pelvis -> narrow waist -> broad chest -> raised neck)
    body = build_sculpted_limb(
        f"rpl_b_{side}",
        [(0.0, 0.44, 0.25), (0.0, 0.28, 0.30), (0.0, 0.06, 0.29), (0.0, -0.14, 0.36), (0.0, -0.26, 0.46), (0.0, -0.32, 0.56)],
        [(0.12, 0.10), (0.19, 0.16), (0.145, 0.13), (0.195, 0.185), (0.185, 0.18), (0.14, 0.14)],
        segments=18,
        mat=mats["lion_stone"],
    )
    parts.append(body)
    # Muscular tucked hind haunches & paws + outstretched forelegs & clawed toes
    sgn = 1.0 if side == "l" else -1.0
    for sx in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"rpl_hh_{side}_{sx}",
            [(sx * 0.14, 0.32, 0.27), (sx * 0.18, 0.24, 0.21), (sx * 0.17, 0.10, 0.19)],
            [(0.09, 0.11), (0.075, 0.08), (0.062, 0.042)],
            segments=12,
            mat=mats["lion_stone"],
        ))
        parts.append(build_sculpted_limb(
            f"rpl_fp_{side}_{sx}",
            [(sx * 0.14, -0.16, 0.32), (sx * 0.14, -0.28, 0.22), (sx * 0.135, -0.45, 0.20), (sx * 0.135, -0.53, 0.19)],
            [(0.078, 0.074), (0.062, 0.056), (0.056, 0.045), (0.068, 0.036)],
            segments=12,
            mat=mats["lion_stone"],
        ))
        # Sculpted toes on forepaw
        for ti in (-1, 0, 1):
            parts.append(make_beveled_box(f"rpl_toe_{side}_{sx}_{ti}", (0.024, 0.050, 0.028), (sx * 0.135 + ti * 0.028, -0.555, 0.18), bevel=0.010, segments=1, mat=mats["lion_stone"]))
    # Curled tail wrapping across flank + tufted tail tip
    tail_pts = [(0.0, 0.44, 0.24), (sgn * 0.16, 0.48, 0.22), (sgn * 0.24, 0.36, 0.20), (sgn * 0.23, 0.16, 0.20)]
    parts.append(make_tube_along_points(f"rpl_tail_{side}", tail_pts, radii=0.026, sides=8, mat=mats["lion_stone"]))
    parts.append(make_beveled_box(f"rpl_tt_{side}", (0.065, 0.085, 0.052), (sgn * 0.23, 0.14, 0.205), bevel=0.020, segments=1, mat=mats["lion_stone"]))
    # Layered radial sculpted mane locks framing the lion's face
    for ring_i, (y_off, z_off, rad, cnt, sz) in enumerate((
        (-0.24, 0.50, 0.175, 11, 0.095),
        (-0.30, 0.57, 0.148, 10, 0.082),
    )):
        for i in range(cnt):
            a = (i / cnt) * math.tau
            lx = math.cos(a) * rad
            lz = z_off + math.sin(a) * rad * 0.92
            if lz < 0.28:
                continue
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=sz)
            for v in bm.verts:
                v.co.y *= 1.18
            m = bpy.data.meshes.new(f"rpl_ml_{side}_{ring_i}_{i}")
            bm.to_mesh(m)
            bm.free()
            o = bpy.data.objects.new(f"rpl_ml_{side}_{ring_i}_{i}", m)
            o.location = (lx, y_off + (0.05 if math.sin(a) > 0.3 else 0.0), lz)
            bpy.context.scene.collection.objects.link(o)
            o.data.materials.append(mats["lion_stone"])
            set_smooth(o, 55.0)
            parts.append(o)
    # Sculpted leonine skull, brow, bridge of nose, snout & rounded ears
    bm_h = bmesh.new()
    bmesh.ops.create_uvsphere(bm_h, u_segments=14, v_segments=12, radius=1.0)
    for v in bm_h.verts:
        v.co.x *= 0.115
        v.co.y *= 0.125
        v.co.z *= 0.105
    m_h = bpy.data.meshes.new(f"rpl_cr_{side}")
    bm_h.to_mesh(m_h)
    bm_h.free()
    cr = bpy.data.objects.new(f"rpl_cr_{side}", m_h)
    cr.location = (0.0, -0.34, 0.585)
    bpy.context.scene.collection.objects.link(cr)
    cr.data.materials.append(mats["lion_stone"])
    set_smooth(cr, 60.0)
    parts.append(cr)
    parts.append(build_sculpted_limb(f"rpl_sn_{side}", [(0.0, -0.38, 0.58), (0.0, -0.46, 0.545), (0.0, -0.50, 0.53)], [(0.072, 0.068), (0.058, 0.054), (0.044, 0.040)], segments=12, mat=mats["lion_stone"]))
    parts.append(make_beveled_box(f"rpl_jaw_{side}", (0.078, 0.095, 0.036), (0.0, -0.45, 0.50), bevel=0.014, segments=1, mat=mats["lion_stone"]))
    for sx in (-1.0, 1.0):
        parts.append(make_beveled_box(f"rpl_ear_{side}_{sx}", (0.042, 0.034, 0.046), (sx * 0.095, -0.30, 0.675), bevel=0.014, segments=1, mat=mats["lion_stone"]))
        parts.append(make_beveled_box(f"rpl_eye_{side}_{sx}", (0.026, 0.022, 0.018), (sx * 0.055, -0.435, 0.605), bevel=0.006, segments=1, mat=mats["walnut"]))
    return join_objects(parts, f"rp_lion_{side}")


def build_rp_cassone() -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    # Carved walnut Renaissance chest (1.5 m wide) with stepped cornice, framed relief panels & claw feet
    parts.append(make_beveled_box("rpc_body", (1.44, 0.56, 0.48), (0.0, 0.0, 0.37), bevel=0.014, mat=mats["walnut"]))
    parts.append(make_beveled_box("rpc_base_m", (1.50, 0.61, 0.055), (0.0, 0.0, 0.125), bevel=0.012, mat=mats["walnut"]))
    parts.append(make_beveled_box("rpc_trim", (1.48, 0.59, 0.028), (0.0, 0.0, 0.155), bevel=0.006, mat=mats["gold"]))
    # Stepped hinged lid
    parts.append(make_beveled_box("rpc_lid1", (1.48, 0.60, 0.045), (0.0, 0.0, 0.632), bevel=0.010, mat=mats["walnut"]))
    parts.append(make_beveled_box("rpc_lid2", (1.54, 0.64, 0.055), (0.0, 0.0, 0.680), bevel=0.016, mat=mats["walnut"]))
    # 3 recessed gilt relief panels with raised walnut stiles & carved medallion bosses
    for px in (-0.43, 0.0, 0.43):
        parts.append(make_beveled_box(f"rpc_pf_{px}", (0.34, 0.585, 0.31), (px, 0.0, 0.375), bevel=0.010, mat=mats["gold"]))
        parts.append(make_beveled_box(f"rpc_pi_{px}", (0.26, 0.595, 0.23), (px, 0.0, 0.375), bevel=0.008, mat=mats["walnut"]))
        parts.append(make_beveled_box(f"rpc_pm_{px}", (0.12, 0.605, 0.12), (px, 0.0, 0.375), bevel=0.020, segments=2, mat=mats["gold"]))
    # Carved pilaster dividers
    for dx in (-0.66, -0.215, 0.215, 0.66):
        parts.append(make_beveled_box(f"rpc_pil_{dx}", (0.055, 0.60, 0.38), (dx, 0.0, 0.375), bevel=0.008, mat=mats["walnut"]))
    parts.append(make_beveled_box("rpc_lock", (0.085, 0.615, 0.12), (0.0, 0.0, 0.525), bevel=0.006, mat=mats["iron"]))
    # Carved bronze/gilt lion-paw feet
    for sx in (-0.64, 0.64):
        for sy in (-0.23, 0.23):
            parts.append(make_beveled_box(f"rpc_ft_{sx}_{sy}", (0.12, 0.14, 0.095), (sx, sy, 0.048), bevel=0.024, segments=2, mat=mats["gold"]))
    return join_objects(parts, "rp_cassone")


def build_rp_chair() -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    # Renaissance Dante/Savonarola X-frame chair with connected wooden armrests & velvet seat/back
    for sy in (-0.19, 0.19):
        parts.append(make_tube_along_points(f"rph_x1_{sy}", [(-0.26, sy, 0.02), (0.0, sy, 0.38), (0.24, sy, 0.66)], radii=0.024, sides=10, mat=mats["walnut"]))
        parts.append(make_tube_along_points(f"rph_x2_{sy}", [(0.26, sy, 0.02), (0.0, sy, 0.38), (-0.24, sy, 0.66)], radii=0.024, sides=10, mat=mats["walnut"]))
        # Floor runner stretcher connecting front & back feet
        parts.append(make_beveled_box(f"rph_run_{sy}", (0.58, 0.052, 0.036), (0.0, sy, 0.020), bevel=0.008, mat=mats["walnut"]))
        # Carved wooden armrest capping the X-frame tips cleanly!
        parts.append(make_beveled_box(f"rph_arm_{sy}", (0.56, 0.058, 0.038), (0.0, sy, 0.665), bevel=0.012, mat=mats["walnut"]))
    # Upright rear back posts joining armrests cleanly to velvet backrest + gilt finials
    for sx in (-0.24, 0.24):
        parts.append(make_beveled_box(f"rph_bp_{sx}", (0.046, 0.048, 0.26), (sx, 0.19, 0.78), bevel=0.008, mat=mats["walnut"]))
        parts.append(make_beveled_box(f"rph_fin_{sx}", (0.052, 0.052, 0.042), (sx, 0.19, 0.92), bevel=0.016, segments=2, mat=mats["gold"]))
    parts.append(make_beveled_box("rph_seat", (0.52, 0.44, 0.065), (0.0, 0.0, 0.44), bevel=0.020, segments=2, mat=mats["velvet_green"]))
    parts.append(make_beveled_box("rph_back", (0.48, 0.048, 0.21), (0.0, 0.19, 0.78), bevel=0.010, mat=mats["velvet_green"]))
    parts.append(make_beveled_box("rph_bt", (0.50, 0.056, 0.032), (0.0, 0.19, 0.89), bevel=0.008, mat=mats["gold"]))
    return join_objects(parts, "rp_chair")


def build_rp_candelabrum() -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    prof = [
        (0.22, 0.0), (0.20, 0.06), (0.12, 0.14), (0.075, 0.22), (0.115, 0.34),
        (0.11, 0.46), (0.068, 0.62), (0.062, 0.84), (0.102, 0.98), (0.095, 1.14),
        (0.055, 1.28), (0.078, 1.38), (0.042, 1.48),
    ]
    parts.append(revolve_profile("rpcd_s", prof, segments=24, mat=mats["bronze"]))
    for kz, kr in ((0.06, 0.21), (0.40, 0.125), (1.06, 0.112), (1.36, 0.088)):
        parts.append(revolve_profile(f"rpcd_k_{kz:.2f}", [(kr * 0.85, kz - 0.02), (kr, kz), (kr * 0.85, kz + 0.02)], segments=20, mat=mats["gold"]))
    for i in range(6):
        ang = (i / 6) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(make_tube_along_points(f"rpcd_a_{i}", [(ca * 0.06, sa * 0.06, 1.32), (ca * 0.28, sa * 0.28, 1.30), (ca * 0.34, sa * 0.34, 1.44)], radii=0.015, sides=6, mat=mats["bronze"]))
        taper = revolve_profile(f"rpcd_t_{i}", [(0.016, 1.44), (0.015, 1.62)], segments=8, mat=mats["wax"])
        taper.location = (ca * 0.34, sa * 0.34, 0.0)
        parts.append(taper)
        fl = revolve_profile(f"rpcd_f_{i}", [(0.0, 1.62), (0.016, 1.66), (0.0, 1.71)], segments=8, mat=mats["flame"])
        fl.location = (ca * 0.34, sa * 0.34, 0.0)
        parts.append(fl)
    return join_objects(parts, "rp_candelabrum")


def build_rp_globe() -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    # Turned walnut baluster stand with brass collar meeting the armillary ring directly (ZERO floating gap!)
    st_prof = [
        (0.22, 0.0), (0.21, 0.05), (0.14, 0.11), (0.065, 0.18), (0.092, 0.30),
        (0.058, 0.44), (0.084, 0.56), (0.048, 0.68), (0.062, 0.745),
    ]
    parts.append(revolve_profile("rpg_st", st_prof, segments=22, mat=mats["walnut"]))
    parts.append(revolve_profile("rpg_col", [(0.048, 0.70), (0.072, 0.73), (0.036, 0.77)], segments=18, mat=mats["brass"]))
    # Armillary sphere rings centered at z = 1.00, radius = 0.26 -> bottom at z = 0.74 (seated firmly in brass collar!)
    for rot in ((0.0, 0.0, 0.0), (0.0, math.pi * 0.5, 0.0), (math.pi * 0.35, 0.4, 0.0), (math.pi * 0.5, 0.0, 0.0)):
        pts = [(math.cos(a) * 0.26, math.sin(a) * 0.26, 0.0) for a in (k * math.tau / 24 for k in range(25))]
        ring = make_tube_along_points(f"rpg_r_{rot[0]:.2f}_{rot[1]:.2f}", pts, radii=0.013, sides=8, mat=mats["brass"], use_nurbs=False)
        ring.rotation_euler = rot
        ring.location = (0.0, 0.0, 1.00)
        parts.append(ring)
    # Central polar axis rod joining sphere firmly to pedestal
    parts.append(revolve_profile("rpg_ax", [(0.010, 0.74), (0.010, 1.26)], segments=10, mat=mats["brass"]))
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=0.056)
    m = bpy.data.meshes.new("rpg_sun")
    bm.to_mesh(m)
    bm.free()
    sun = bpy.data.objects.new("rpg_sun", m)
    sun.location = (0.0, 0.0, 1.00)
    bpy.context.scene.collection.objects.link(sun)
    sun.data.materials.append(mats["gold"])
    set_smooth(sun, 60.0)
    parts.append(sun)
    return join_objects(parts, "rp_globe")


def build_rp_majolica() -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    # Smooth 16-point rounded Renaissance majolica apothecary jar with paired scroll handles
    prof = [
        (0.10, 0.0), (0.125, 0.025), (0.115, 0.055), (0.095, 0.09), (0.125, 0.15),
        (0.165, 0.22), (0.188, 0.30), (0.188, 0.38), (0.162, 0.45), (0.122, 0.50),
        (0.102, 0.53), (0.112, 0.56), (0.138, 0.59), (0.130, 0.605), (0.108, 0.59),
    ]
    parts.append(revolve_profile("rpm_b", prof, segments=28, mat=mats["porcelain"]))
    parts.append(revolve_profile("rpm_c", [(0.172, 0.25), (0.193, 0.31), (0.192, 0.38), (0.170, 0.43)], segments=28, mat=mats["cobalt"]))
    parts.append(revolve_profile("rpm_f", [(0.126, 0.02), (0.132, 0.045), (0.112, 0.06)], segments=28, mat=mats["gold"]))
    parts.append(revolve_profile("rpm_g", [(0.105, 0.535), (0.142, 0.59), (0.132, 0.608)], segments=28, mat=mats["gold"]))
    for sx in (-1.0, 1.0):
        hpts = [(sx * 0.16, 0.0, 0.44), (sx * 0.24, 0.0, 0.48), (sx * 0.25, 0.0, 0.38), (sx * 0.19, 0.0, 0.30)]
        parts.append(make_tube_along_points(f"rpm_h_{sx}", hpts, radii=0.015, sides=8, mat=mats["gold"]))
    return join_objects(parts, "rp_majolica")


def build_rp_rug() -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("rpr_base", (2.40, 1.60, 0.018), (0.0, 0.0, 0.009), bevel=0.004, segments=1, mat=mats["velvet_red"]))
    parts.append(make_beveled_box("rpr_bor", (2.10, 1.30, 0.022), (0.0, 0.0, 0.011), bevel=0.003, segments=1, mat=mats["gold"]))
    parts.append(make_beveled_box("rpr_in", (1.86, 1.06, 0.024), (0.0, 0.0, 0.012), bevel=0.003, segments=1, mat=mats["velvet_green"]))
    med = revolve_profile("rpr_med", [(0.0, 0.028), (0.34, 0.026), (0.36, 0.018)], segments=16, mat=mats["gold"])
    parts.append(med)
    return join_objects(parts, "rp_rug")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material, inner_mat: bpy.types.Material, pediment: bool = False) -> bpy.types.Object:
    mats = rp_materials()
    parts: list[bpy.types.Object] = []
    w, h, bw, dp = 1.20, 0.90, 0.095, 0.072
    hw, hh = w * 0.5, h * 0.5
    parts.append(make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.014, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.014, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.014, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.014, segments=1, mat=bar_mat))
    iw, ih = w - bw * 1.65, h - bw * 1.65
    fw = 0.020
    parts.append(make_beveled_box(f"{asset_id}_it", (iw, dp + 0.012, fw), (0.0, -0.006, ih * 0.5), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_ib", (iw, dp + 0.012, fw), (0.0, -0.006, -ih * 0.5), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_il", (fw, dp + 0.012, ih), (-iw * 0.5, -0.006, 0.0), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_ir", (fw, dp + 0.012, ih), (iw * 0.5, -0.006, 0.0), bevel=0.004, segments=1, mat=inner_mat))
    if pediment:
        parts.append(make_extruded_xz(f"{asset_id}_ped", [(-0.62, 0.0), (0.62, 0.0), (0.0, 0.22)], dp + 0.02, (0.0, -0.01, hh), mat=mats["gold"], bevel=0.008))
    return join_objects(parts, asset_id)


def main() -> None:
    ensure_dirs()
    mf = rp_materials
    specs = [
        ("rp_figure", build_rp_figure, "hero", (0.0, 0.0, 0.65)),
        ("rp_lion_l", lambda: build_rp_lion("l"), "statue", (0.0, -0.1, 0.15)),
        ("rp_lion_r", lambda: build_rp_lion("r"), "statue", (0.0, -0.1, 0.15)),
        ("rp_cassone", build_rp_cassone, "furniture", (0.0, 0.0, 0.15)),
        ("rp_chair", build_rp_chair, "furniture", (0.0, 0.0, 0.2)),
        ("rp_candelabrum", build_rp_candelabrum, "furniture", (0.0, 0.0, 0.4)),
        ("rp_globe", build_rp_globe, "small", (0.0, 0.0, 0.3)),
        ("rp_majolica", build_rp_majolica, "small", (0.0, 0.0, 0.18)),
        ("rp_rug", build_rp_rug, "furniture", (0.0, 0.0, 0.0)),
        ("rp_frame_1", lambda: _build_frame("rp_frame_1", mf()["gold"], mf()["cream"], False), "arch", (0.0, 0.0, 0.2)),
        ("rp_frame_2", lambda: _build_frame("rp_frame_2", mf()["walnut"], mf()["gold"], True), "arch", (0.0, 0.0, 0.2)),
        ("rp_frame_3", lambda: _build_frame("rp_frame_3", mf()["ebony"], mf()["gold"], False), "arch", (0.0, 0.0, 0.2)),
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
            reference_notes=[f"Renaissance Palazzo B6.3 asset ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
