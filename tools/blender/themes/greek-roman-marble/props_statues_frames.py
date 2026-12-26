"""
B6.2 Greek & Roman Marble Hero, Statues, Furniture, Props & Frames:
  - gr_nike (HERO fallback per B6.2: monumental 2.2 m sculpted marble & bronze volute krater on stepped prow plinth — dignified silhouette!)
  - gr_amphora_a (0.8 m black-on-terracotta amphora)
  - gr_krater (0.9 m terracotta & bronze volute krater)
  - gr_horsehead (0.7 m carved marble horse head on bronze plinth)
  - gr_philosopher (bearded classical philosopher bust on pedestal)
  - gr_bench (curved marble exedra 2 m with bronze lion-paw ends)
  - gr_tripod (bronze brazier 1.2 m, 3 animal legs, ember glow)
  - gr_laurel (R9 laurel tree in terracotta pot with rope band)
  - gr_frame_1..3 (bronze flat w/ bead, white marble stepped, black w/ gold meander corners)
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
from phase9_lib.recipes import join_objects, make_beveled_box, make_tube_along_points, revolve_profile, set_smooth
from phase9_lib.statues import build_human_head, build_sculpted_limb


def build_gr_nike() -> bpy.types.Object:
    """Monumental 2.2 m classical marble & bronze winged volute krater on stepped prow plinth (B6.2 HERO fallback)."""
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    # Stepped ship-prow / classical pedestal (z = 0.0 - 0.72 m)
    parts.append(make_beveled_box("gn_p1", (1.12, 1.12, 0.16), (0.0, 0.0, 0.08), bevel=0.018, mat=mats["marble_warm"]))
    parts.append(make_beveled_box("gn_p2", (0.94, 0.94, 0.42), (0.0, 0.0, 0.37), bevel=0.016, mat=mats["marble_white"]))
    parts.append(make_beveled_box("gn_pt", (1.02, 1.02, 0.12), (0.0, 0.0, 0.64), bevel=0.014, mat=mats["marble_warm"]))
    parts.append(make_beveled_box("gn_band", (0.98, 0.98, 0.05), (0.0, 0.0, 0.56), bevel=0.008, mat=mats["bronze"]))
    # Monumental fluted marble & bronze volute krater (z = 0.70 - 2.22 m)
    k_prof = [
        (0.28, 0.70), (0.30, 0.78), (0.14, 0.90), (0.20, 1.06), (0.42, 1.28),
        (0.46, 1.48), (0.36, 1.68), (0.28, 1.80), (0.36, 1.94), (0.42, 2.04), (0.36, 2.06),
    ]
    parts.append(revolve_profile("gn_krater", k_prof, segments=32, mat=mats["marble_warm"]))
    parts.append(revolve_profile("gn_collar", [(0.44, 1.40), (0.48, 1.46), (0.44, 1.52)], segments=32, mat=mats["terracotta"]))
    parts.append(revolve_profile("gn_rim", [(0.36, 2.00), (0.44, 2.04), (0.42, 2.08)], segments=32, mat=mats["bronze"]))
    # Sweeping winged bronze volute handles soaring up to 2.34 m
    for sx in (-1.0, 1.0):
        pts = [
            (sx * 0.42, 0.0, 1.46), (sx * 0.60, 0.0, 1.64), (sx * 0.64, 0.0, 1.96),
            (sx * 0.54, 0.0, 2.24), (sx * 0.36, 0.0, 2.16), (sx * 0.36, 0.0, 2.02),
        ]
        parts.append(make_tube_along_points(f"gn_vh_{sx}", pts, radii=0.042, sides=10, mat=mats["bronze"]))
        # Spiral volute boss
        parts.append(revolve_profile(f"gn_vb_{sx}", [(0.0, -0.04), (0.09, 0.0), (0.0, 0.04)], segments=14, mat=mats["gold"]))
        parts[-1].rotation_euler.x = math.pi * 0.5
        parts[-1].location = (sx * 0.49, 0.0, 2.14)
    return join_objects(parts, "gr_nike")


def build_gr_amphora() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    prof = [(0.10, 0.0), (0.11, 0.06), (0.06, 0.14), (0.20, 0.34), (0.22, 0.48), (0.13, 0.60), (0.09, 0.68), (0.14, 0.78), (0.12, 0.80)]
    parts.append(revolve_profile("ga_body", prof, segments=26, mat=mats["terracotta"]))
    parts.append(revolve_profile("ga_band1", [(0.205, 0.36), (0.228, 0.42), (0.224, 0.47)], segments=26, mat=mats["black_glaze"]))
    parts.append(revolve_profile("ga_band2", [(0.095, 0.69), (0.145, 0.77)], segments=26, mat=mats["black_glaze"]))
    for sx in (-1.0, 1.0):
        pts = [(sx * 0.11, 0.0, 0.74), (sx * 0.24, 0.0, 0.70), (sx * 0.26, 0.0, 0.56), (sx * 0.20, 0.0, 0.48)]
        parts.append(make_tube_along_points(f"ga_h_{sx}", pts, radii=0.018, sides=8, mat=mats["black_glaze"]))
    return join_objects(parts, "gr_amphora_a")


def build_gr_krater() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    prof = [(0.14, 0.0), (0.16, 0.08), (0.09, 0.18), (0.24, 0.40), (0.28, 0.56), (0.22, 0.70), (0.30, 0.84), (0.26, 0.86)]
    parts.append(revolve_profile("gk_body", prof, segments=26, mat=mats["terracotta"]))
    parts.append(revolve_profile("gk_rim", [(0.28, 0.80), (0.32, 0.84), (0.30, 0.87)], segments=26, mat=mats["bronze"]))
    for sx in (-1.0, 1.0):
        pts = [(sx * 0.25, 0.0, 0.52), (sx * 0.36, 0.0, 0.68), (sx * 0.34, 0.0, 0.90), (sx * 0.26, 0.0, 0.84)]
        parts.append(make_tube_along_points(f"gk_h_{sx}", pts, radii=0.022, sides=8, mat=mats["bronze"]))
    return join_objects(parts, "gr_krater")


def build_gr_horsehead() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    # Black marble & bronze stepped plinth
    parts.append(make_beveled_box("gh_pl", (0.36, 0.44, 0.10), (0.0, 0.0, 0.05), bevel=0.012, mat=mats["marble_black"]))
    parts.append(make_beveled_box("gh_pt", (0.28, 0.36, 0.045), (0.0, 0.0, 0.122), bevel=0.008, mat=mats["bronze"]))
    # Sculpted arched classical equine neck (Selene-style silhouette)
    neck = build_sculpted_limb(
        "gh_neck",
        [(0.0, 0.13, 0.14), (0.0, 0.10, 0.28), (0.0, 0.06, 0.44), (0.0, 0.01, 0.57), (0.0, -0.02, 0.63)],
        [(0.118, 0.165), (0.108, 0.155), (0.098, 0.138), (0.088, 0.112), (0.080, 0.098)],
        segments=18,
        mat=mats["marble_warm"],
    )
    parts.append(neck)
    # Rounded cranium/poll + pronounced cheek/jowl mass (giving real equine silhouette!)
    bm_p = bmesh.new()
    bmesh.ops.create_uvsphere(bm_p, u_segments=16, v_segments=12, radius=1.0)
    for v in bm_p.verts:
        v.co.x *= 0.086
        v.co.y *= 0.118
        v.co.z *= 0.098
    m_p = bpy.data.meshes.new("gh_poll")
    bm_p.to_mesh(m_p)
    bm_p.free()
    poll = bpy.data.objects.new("gh_poll", m_p)
    poll.location = (0.0, -0.02, 0.59)
    bpy.context.scene.collection.objects.link(poll)
    poll.data.materials.append(mats["marble_warm"])
    set_smooth(poll, 60.0)
    parts.append(poll)
    for sx in (-1.0, 1.0):
        bm_j = bmesh.new()
        bmesh.ops.create_uvsphere(bm_j, u_segments=12, v_segments=10, radius=1.0)
        for v in bm_j.verts:
            v.co.x *= 0.044
            v.co.y *= 0.085
            v.co.z *= 0.072
        m_j = bpy.data.meshes.new(f"gh_jowl_{sx}")
        bm_j.to_mesh(m_j)
        bm_j.free()
        jowl = bpy.data.objects.new(f"gh_jowl_{sx}", m_j)
        jowl.location = (sx * 0.056, -0.07, 0.525)
        bpy.context.scene.collection.objects.link(jowl)
        jowl.data.materials.append(mats["marble_warm"])
        set_smooth(jowl, 60.0)
        parts.append(jowl)
        # Brow ridge + carved almond eye + flared nostril wing
        parts.append(make_beveled_box(f"gh_brow_{sx}", (0.026, 0.052, 0.024), (sx * 0.072, -0.105, 0.585), bevel=0.008, segments=1, mat=mats["marble_white"]))
        parts.append(make_beveled_box(f"gh_eye_{sx}", (0.020, 0.032, 0.018), (sx * 0.074, -0.112, 0.562), bevel=0.006, segments=1, mat=mats["marble_black"]))
        bm_n = bmesh.new()
        bmesh.ops.create_uvsphere(bm_n, u_segments=10, v_segments=8, radius=0.024)
        m_n = bpy.data.meshes.new(f"gh_nos_{sx}")
        bm_n.to_mesh(m_n)
        bm_n.free()
        nos = bpy.data.objects.new(f"gh_nos_{sx}", m_n)
        nos.location = (sx * 0.034, -0.328, 0.378)
        bpy.context.scene.collection.objects.link(nos)
        nos.data.materials.append(mats["marble_warm"])
        set_smooth(nos, 55.0)
        parts.append(nos)
    # Tapered equine bridge of nose & rounded muzzle/jaw
    head = build_sculpted_limb(
        "gh_head",
        [(0.0, -0.04, 0.59), (0.0, -0.15, 0.52), (0.0, -0.26, 0.43), (0.0, -0.33, 0.365), (0.0, -0.36, 0.355)],
        [(0.082, 0.095), (0.068, 0.078), (0.052, 0.062), (0.046, 0.054), (0.038, 0.042)],
        segments=16,
        mat=mats["marble_warm"],
    )
    parts.append(head)
    # Subtle lower jaw/lip separation
    parts.append(make_beveled_box("gh_chin", (0.066, 0.088, 0.034), (0.0, -0.295, 0.340), bevel=0.012, segments=1, mat=mats["marble_warm"]))
    # Swept layered classical mane crest (9 sculpted curving locks protruding clearly along spine!)
    for i in range(9):
        t = i / 8
        z = 0.20 + t * 0.46
        y = 0.24 - t * 0.20 + math.sin(t * math.pi) * 0.05
        lock_pts = [
            (0.0, y - 0.04, z + 0.02),
            (0.0, y + 0.04, z + 0.01),
            (0.014 if i % 2 == 0 else -0.014, y + 0.085, z - 0.045),
        ]
        parts.append(make_tube_along_points(f"gh_mane_{i}", lock_pts, radii=0.026, sides=8, mat=mats["marble_white"]))
    # Forelock tuft between ears
    parts.append(make_tube_along_points("gh_flk", [(0.0, 0.0, 0.665), (0.0, -0.06, 0.665), (0.0, -0.105, 0.625)], radii=0.022, sides=8, mat=mats["marble_white"]))
    # Pointed sculpted ears tilted forward
    for sx in (-1.0, 1.0):
        ear = build_sculpted_limb(
            f"gh_ear_{sx}",
            [(sx * 0.048, 0.015, 0.645), (sx * 0.056, 0.010, 0.695), (sx * 0.052, -0.008, 0.742)],
            [(0.022, 0.030), (0.018, 0.024), (0.007, 0.010)],
            segments=10,
            mat=mats["marble_warm"],
        )
        parts.append(ear)
    return join_objects(parts, "gr_horsehead")


def build_gr_philosopher() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    # Fluted marble pedestal (1.1 m) + classical bearded bust with toga folds & curly locks
    parts.append(make_beveled_box("gp_pb", (0.46, 0.46, 0.12), (0.0, 0.0, 0.06), bevel=0.012, mat=mats["marble_warm"]))
    parts.append(revolve_profile("gp_col", [(0.155, 0.12), (0.145, 0.98)], segments=20, mat=mats["marble_warm"]))
    parts.append(make_beveled_box("gp_pt", (0.44, 0.44, 0.10), (0.0, 0.0, 1.03), bevel=0.012, mat=mats["marble_warm"]))
    parts.append(revolve_profile("gp_soc", [(0.11, 1.08), (0.06, 1.16), (0.11, 1.22)], segments=16, mat=mats["marble_white"]))
    parts.append(build_sculpted_limb("gp_sh", [(0.0, 0.0, 1.22), (0.0, 0.0, 1.38), (0.0, 0.0, 1.45)], [(0.16, 0.10), (0.26, 0.13), (0.12, 0.095)], segments=18, mat=mats["marble_white"]))
    # Diagonal himation drape sash across chest
    parts.append(make_tube_along_points("gp_sash", [(-0.22, -0.02, 1.38), (-0.06, -0.11, 1.30), (0.16, -0.08, 1.24)], radii=0.036, sides=8, mat=mats["marble_warm"]))
    head = build_human_head("gp_head", head_h=0.25, mat=mats["marble_white"], with_neck=True)
    head.location = (0.0, 0.0, 1.45)
    parts.append(head)
    # Sculpted classical curly hair wreath + fuller tiered philosopher beard
    for i in range(9):
        ang = math.radians(-115 + i * 28.75)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.044)
        m = bpy.data.meshes.new(f"gp_hc_{i}")
        bm.to_mesh(m)
        bm.free()
        o = bpy.data.objects.new(f"gp_hc_{i}", m)
        o.location = (math.sin(ang) * 0.095, math.cos(ang) * 0.092 + 0.01, 1.62 + (0.03 if abs(i - 4) < 2 else 0.0))
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(mats["marble_warm"])
        set_smooth(o, 60.0)
        parts.append(o)
    parts.append(build_sculpted_limb("gp_beard", [(0.0, -0.065, 1.49), (0.0, -0.082, 1.42), (0.0, -0.060, 1.36)], [(0.078, 0.048), (0.068, 0.052), (0.038, 0.032)], segments=12, mat=mats["marble_white"]))
    return join_objects(parts, "gr_philosopher")


def build_gr_bench() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    # Smooth curved marble exedra bench (2.0 m wide, centered at x=0, y=0!)
    bm = bmesh.new()
    segs = 16
    half_depth = 0.25
    z_bot, z_top = 0.40, 0.49
    rings = []
    for i in range(segs + 1):
        u = (i / segs) * 2.0 - 1.0  # -1..+1
        cx = u * 0.98
        cy = (u * u - 0.5) * 0.34
        # normal perpendicular to gentle curve
        dydx = 2.0 * u * 0.34 / 0.98
        inv_l = 1.0 / math.hypot(1.0, dydx)
        nx, ny = -dydx * inv_l, inv_l
        v_fb = bm.verts.new((cx - nx * half_depth, cy - ny * half_depth, z_bot))
        v_bb = bm.verts.new((cx + nx * half_depth, cy + ny * half_depth, z_bot))
        v_bt = bm.verts.new((cx + nx * half_depth, cy + ny * half_depth, z_top))
        v_ft = bm.verts.new((cx - nx * half_depth, cy - ny * half_depth, z_top))
        rings.append((v_fb, v_bb, v_bt, v_ft))
    for i in range(segs):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(4):
            jn = (j + 1) % 4
            bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))
    bm.faces.new((rings[0][3], rings[0][2], rings[0][1], rings[0][0]))
    bm.faces.new((rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.012, segments=2, affect="EDGES", clamp_overlap=True)
    m_seat = bpy.data.meshes.new("grb_seat")
    bm.to_mesh(m_seat)
    bm.free()
    seat = bpy.data.objects.new("grb_seat", m_seat)
    bpy.context.scene.collection.objects.link(seat)
    seat.data.materials.append(mats["marble_warm"])
    set_smooth(seat, 45.0)
    parts.append(seat)
    # Carved marble scroll supports & bronze lion-paw feet directly under the curved ends
    for sx in (-0.76, 0.76):
        u = sx / 0.98
        ly = (u * u - 0.5) * 0.34
        parts.append(make_beveled_box(f"grb_leg_{sx}", (0.14, 0.44, 0.33), (sx, ly, 0.24), bevel=0.016, segments=1, mat=mats["marble_warm"]))
        parts.append(make_beveled_box(f"grb_cap_{sx}", (0.18, 0.48, 0.055), (sx, ly, 0.385), bevel=0.012, segments=1, mat=mats["marble_white"]))
        parts.append(make_beveled_box(f"grb_paw_{sx}", (0.20, 0.52, 0.08), (sx, ly, 0.04), bevel=0.018, segments=1, mat=mats["bronze"]))
    return join_objects(parts, "gr_bench")


def build_gr_tripod() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    # 1.2 m bronze tripod brazier with 3 lion legs, circular ring & glowing embers
    for i in range(3):
        ang = (i / 3) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [(ca * 0.34, sa * 0.34, 0.02), (ca * 0.28, sa * 0.28, 0.48), (ca * 0.25, sa * 0.25, 0.96)]
        parts.append(make_tube_along_points(f"grt_leg_{i}", pts, radii=0.024, sides=8, mat=mats["bronze"]))
        parts.append(make_beveled_box(f"grt_paw_{i}", (0.09, 0.09, 0.05), (ca * 0.34, sa * 0.34, 0.025), bevel=0.014, mat=mats["gold"]))
    parts.append(revolve_profile("grt_ring", [(0.22, 0.46), (0.28, 0.48), (0.22, 0.50)], segments=20, mat=mats["bronze"]))
    parts.append(revolve_profile("grt_bowl", [(0.0, 0.86), (0.18, 0.88), (0.34, 1.00), (0.36, 1.06), (0.30, 1.06), (0.14, 0.94), (0.0, 0.92)], segments=24, mat=mats["bronze"]))
    parts.append(revolve_profile("grt_emb", [(0.0, 1.02), (0.24, 1.00), (0.22, 0.97)], segments=16, mat=mats["ember"]))
    return join_objects(parts, "gr_tripod")


def build_gr_laurel() -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    # Terracotta pot with rope band + sculpted laurel trunk + clustered foliage canopy
    pot = [(0.16, 0.0), (0.24, 0.42), (0.28, 0.48), (0.24, 0.52), (0.20, 0.48)]
    parts.append(revolve_profile("grl_pot", pot, segments=22, mat=mats["terracotta"]))
    parts.append(revolve_profile("grl_rope", [(0.228, 0.34), (0.260, 0.37), (0.232, 0.40)], segments=22, mat=mats["rope"]))
    parts.append(build_sculpted_limb("grl_tr", [(0.0, 0.0, 0.42), (0.03, 0.01, 0.86), (0.0, 0.0, 1.24)], [(0.055, 0.055), (0.044, 0.044), (0.032, 0.032)], segments=10, mat=mats["cedar"]))
    # Clustered leaf crown lobes (never a single plain sphere!)
    crown_offs = [(0.0, 0.0, 1.56, 0.34), (0.20, 0.14, 1.42, 0.24), (-0.22, 0.10, 1.44, 0.25), (0.08, -0.22, 1.40, 0.23), (-0.10, -0.16, 1.62, 0.22), (0.14, 0.06, 1.68, 0.20)]
    for ci, (cx, cy, cz, cr) in enumerate(crown_offs):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=cr)
        for v in bm.verts:
            v.co.z *= 0.86
        m = bpy.data.meshes.new(f"grl_lf_{ci}")
        bm.to_mesh(m)
        bm.free()
        o = bpy.data.objects.new(f"grl_lf_{ci}", m)
        o.location = (cx, cy, cz)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(mats["foliage"])
        set_smooth(o, 50.0)
        parts.append(o)
    return join_objects(parts, "gr_laurel")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material, inner_mat: bpy.types.Material, corners: bool = False) -> bpy.types.Object:
    mats = gr_materials()
    parts: list[bpy.types.Object] = []
    w, h, bw, dp = 1.20, 0.90, 0.084, 0.062
    hw, hh = w * 0.5, h * 0.5
    parts.append(make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.010, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.010, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.010, segments=1, mat=bar_mat))
    parts.append(make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.010, segments=1, mat=bar_mat))
    iw, ih = w - bw * 1.65, h - bw * 1.65
    fw = 0.020
    parts.append(make_beveled_box(f"{asset_id}_it", (iw, dp + 0.010, fw), (0.0, -0.005, ih * 0.5), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_ib", (iw, dp + 0.010, fw), (0.0, -0.005, -ih * 0.5), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_il", (fw, dp + 0.010, ih), (-iw * 0.5, -0.005, 0.0), bevel=0.004, segments=1, mat=inner_mat))
    parts.append(make_beveled_box(f"{asset_id}_ir", (fw, dp + 0.010, ih), (iw * 0.5, -0.005, 0.0), bevel=0.004, segments=1, mat=inner_mat))
    if corners:
        for sx in (-hw + 0.045, hw - 0.045):
            for sz in (-hh + 0.045, hh - 0.045):
                parts.append(make_beveled_box(f"{asset_id}_c_{sx:.2f}_{sz:.2f}", (0.095, dp + 0.018, 0.095), (sx, -0.006, sz), bevel=0.010, segments=1, mat=mats["gold"]))
    return join_objects(parts, asset_id)


def main() -> None:
    ensure_dirs()
    mf = gr_materials
    specs = [
        ("gr_nike", build_gr_nike, "hero", (0.0, 0.0, 0.72)),
        ("gr_amphora_a", build_gr_amphora, "small", (0.0, 0.0, 0.25)),
        ("gr_krater", build_gr_krater, "furniture", (0.0, 0.0, 0.25)),
        ("gr_horsehead", build_gr_horsehead, "statue", (0.0, 0.0, 0.22)),
        ("gr_philosopher", build_gr_philosopher, "statue", (0.0, 0.0, 0.52)),
        ("gr_bench", build_gr_bench, "furniture", (0.0, 0.0, 0.12)),
        ("gr_tripod", build_gr_tripod, "furniture", (0.0, 0.0, 0.35)),
        ("gr_laurel", build_gr_laurel, "furniture", (0.0, 0.0, 0.45)),
        ("gr_frame_1", lambda: _build_frame("gr_frame_1", mf()["bronze"], mf()["gold"], False), "arch", (0.0, 0.0, 0.2)),
        ("gr_frame_2", lambda: _build_frame("gr_frame_2", mf()["marble_warm"], mf()["bronze"], False), "arch", (0.0, 0.0, 0.2)),
        ("gr_frame_3", lambda: _build_frame("gr_frame_3", mf()["marble_black"], mf()["gold"], True), "arch", (0.0, 0.0, 0.2)),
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
            reference_notes=[f"Greek and Roman Marble B6.2 asset ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
