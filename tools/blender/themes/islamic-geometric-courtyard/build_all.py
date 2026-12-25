"""One-command build of all 18 Islamic Geometric Courtyard (B6.10, prefix `is_`) assets.
STRICT COMPLIANCE: Pure geometry & botanical motifs only. ZERO people, ZERO animals, ZERO sacred/Quranic text.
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

from phase9_lib.materials import get_material, hex_to_linear_rgba
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, make_tube_along_points, revolve_profile, set_smooth

THEME_ID = "islamic-geometric-courtyard"
GLB_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_OUT_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID


def pigment(name: str, hex_color: str, roughness: float = 0.72, metallic: float = 0.0, emissive: float = 0.0) -> bpy.types.Material:
    ex = bpy.data.materials.get(name)
    if ex is not None:
        return ex
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    c = hex_to_linear_rgba(hex_color)
    bsdf.inputs["Base Color"].default_value = c
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emissive > 0.0 and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = c
        bsdf.inputs["Emission Strength"].default_value = emissive
    return m


def is_mats() -> dict[str, bpy.types.Material]:
    return {
        "limestone": pigment("IS_LIMESTONE", "#E7DCC6", 0.78),
        "marble_white": get_material("M_MARBLE_WHITE"),
        "turquoise": get_material("M_GLAZE_TURQ"),
        "cobalt": get_material("M_GLAZE_COBALT"),
        "brass": get_material("M_BRASS"),
        "gold": get_material("M_GOLD"),
        "cedar": get_material("M_CEDAR"),
        "water": get_material("M_WATER"),
        "foliage": get_material("M_FOLIAGE"),
        "glow": pigment("IS_GLOW", "#FFE2A6", 0.25, 0.0, 0.80),
        "cushion": get_material("M_VELVET_GREEN"),
        "linen": get_material("M_LINEN"),
        "carpet_r": pigment("IS_CARPET", "#7B2D32", 0.92),
    }


def _star_ring(name: str, r_outer: float, r_inner: float, n_pts: int, z0: float, z1: float, mat: bpy.types.Material) -> bpy.types.Object:
    """Extrudes a crisp mathematical n-point Islamic girih star prism."""
    bm = bmesh.new()
    bot_v = []
    top_v = []
    total = n_pts * 2
    for i in range(total):
        a = (i / total) * math.tau
        r = r_outer if i % 2 == 0 else r_inner
        bot_v.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z0)))
        top_v.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z1)))
    bm.faces.new(list(reversed(bot_v)))
    bm.faces.new(top_v)
    for i in range(total):
        ni = (i + 1) % total
        bm.faces.new((bot_v[i], bot_v[ni], top_v[ni], top_v[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=0.008, segments=1, affect="EDGES", clamp_overlap=True)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(mat)
    set_smooth(o, 35.0)
    return o


def build_is_arcade() -> bpy.types.Object:
    """Pointed horseshoe archway (2.2 m clear opening) with slender twin marble columns & carved spandrels."""
    m = is_mats()
    hw, dh = 1.10, 2.28
    p = []
    for sx in (-1.0, 1.0):
        # Outer limestone pier + turquoise tile trim
        p.append(make_beveled_box(f"isa_p_{sx}", (0.30, 0.44, dh + 1.15), (sx * (hw + 0.30), 0.0, (dh + 1.15) * 0.5), bevel=0.012, segments=1, mat=m["limestone"]))
        # Slender twin marble shafts
        for sy in (-0.11, 0.11):
            sh = revolve_profile(f"isa_c_{sx}_{sy}", [(0.085, 0.0), (0.085, 0.14), (0.055, 0.22), (0.052, 1.98), (0.075, 2.12), (0.095, 2.24)], segments=14, mat=m["marble_white"])
            sh.location = (sx * (hw + 0.08), sy, 0.0)
            p.append(sh)
        # 3-tier stepped muqarnas impost capital block
        for ti, (w, tz) in enumerate(((0.22, 2.24), (0.27, 2.34), (0.32, 2.44))):
            p.append(make_beveled_box(f"isa_m_{sx}_{ti}", (w, 0.38, 0.09), (sx * (hw + 0.08), 0.0, tz), bevel=0.008, segments=1, mat=m["limestone"]))
    # Smooth horseshoe-pointed arch curve (1.25 circle pinching inward above impost)
    arch_pts = []
    for i in range(25):
        t = i / 24
        if t <= 0.5:
            u = t * 2.0
            a = math.radians(-22) + u * math.radians(112)
            x = -math.cos(a) * (hw + 0.06)
            z = dh + 0.48 + math.sin(a) * 0.72 + (u ** 3) * 0.20
        else:
            u = (1.0 - t) * 2.0
            a = math.radians(-22) + u * math.radians(112)
            x = math.cos(a) * (hw + 0.06)
            z = dh + 0.48 + math.sin(a) * 0.72 + (u ** 3) * 0.20
        arch_pts.append((x, 0.0, z))
    p.append(make_tube_along_points("isa_arch", arch_pts, radii=0.11, sides=8, mat=m["limestone"], use_nurbs=False))
    # Turquoise & cobalt geometric spandrel header frieze
    p.append(make_beveled_box("isa_hdr", (3.0, 0.46, 0.16), (0.0, 0.0, dh + 1.38), bevel=0.010, segments=1, mat=m["turquoise"]))
    p.append(make_beveled_box("isa_hdb", (3.0, 0.48, 0.06), (0.0, 0.0, dh + 1.49), bevel=0.006, segments=1, mat=m["brass"]))
    return join_objects(p, "is_arcade")


def build_is_dado() -> bpy.types.Object:
    m = is_mats()
    p = [
        make_beveled_box("isd_bg", (3.0, 0.18, 1.12), (0.0, 0.0, 0.56), bevel=0.006, segments=1, mat=m["limestone"]),
        make_beveled_box("isd_cap", (3.0, 0.22, 0.06), (0.0, 0.0, 1.13), bevel=0.008, segments=1, mat=m["brass"]),
    ]
    for sx in (-1.0, 0.0, 1.0):
        st = _star_ring(f"isd_st_{sx}", 0.36, 0.19, 8, -0.025, 0.025, m["turquoise"] if sx != 0.0 else m["cobalt"])
        st.rotation_euler.x = math.pi * 0.5
        st.location = (sx, -0.095, 0.58)
        p.append(st)
        st2 = _star_ring(f"isd_si_{sx}", 0.16, 0.09, 8, -0.032, 0.032, m["brass"])
        st2.rotation_euler.x = math.pi * 0.5
        st2.location = (sx, -0.10, 0.58)
        p.append(st2)
    return join_objects(p, "is_dado")


def build_is_muqarnas_corner() -> bpy.types.Object:
    m = is_mats()
    p = []
    # 3 tiers of stepped honeycomb muqarnas niche cells
    for ti, (z, r, cnt) in enumerate(((0.0, 0.22, 4), (0.18, 0.36, 6), (0.36, 0.52, 8))):
        for i in range(cnt):
            a = (i / cnt) * math.pi * 0.5
            cell = make_beveled_box(f"ismq_{ti}_{i}", (0.14, 0.14, 0.20), (math.cos(a) * r, math.sin(a) * r, z + 0.10), bevel=0.012, segments=1, mat=m["limestone"] if (i + ti) % 2 == 0 else m["turquoise"])
            cell.rotation_euler.z = a
            p.append(cell)
    return join_objects(p, "is_muqarnas_corner")


def build_is_cornice() -> bpy.types.Object:
    m = is_mats()
    p = [make_beveled_box("isc_b", (3.0, 0.24, 0.20), (0.0, 0.0, 0.10), bevel=0.008, segments=1, mat=m["limestone"])]
    for i in range(6):
        cx = -1.25 + i * 0.50
        p.append(make_beveled_box(f"isc_c1_{i}", (0.28, 0.22, 0.14), (cx, 0.0, 0.27), bevel=0.006, segments=1, mat=m["limestone"]))
        p.append(make_beveled_box(f"isc_c2_{i}", (0.16, 0.22, 0.14), (cx, 0.0, 0.41), bevel=0.006, segments=1, mat=m["turquoise"]))
    return join_objects(p, "is_cornice")


def build_is_floor() -> bpy.types.Object:
    m = is_mats()
    p = [make_beveled_box("isfl_b", (3.0, 3.0, 0.06), (0.0, 0.0, 0.03), bevel=0.0, segments=1, mat=m["limestone"])]
    st_out = _star_ring("isfl_s1", 0.96, 0.62, 8, 0.060, 0.072, m["turquoise"])
    st_in = _star_ring("isfl_s2", 0.52, 0.30, 8, 0.062, 0.075, m["cobalt"])
    st_c = _star_ring("isfl_s3", 0.22, 0.12, 8, 0.064, 0.078, m["brass"])
    p.extend([st_out, st_in, st_c])
    for sy in (-1.38, 1.38):
        p.append(make_beveled_box(f"isfl_by_{sy}", (3.0, 0.20, 0.015), (0.0, sy, 0.066), bevel=0.0, segments=1, mat=m["cobalt"]))
    return join_objects(p, "is_floor")


def build_is_fountain() -> bpy.types.Object:
    """HERO (B6.10): Two-tier sculpted white marble courtyard fountain with 8-point star basin (2.2 m wide)."""
    m = is_mats()
    p = [
        _star_ring("isf_step", 1.18, 0.98, 8, 0.0, 0.12, m["limestone"]),
        _star_ring("isf_wall", 1.06, 0.88, 8, 0.12, 0.58, m["marble_white"]),
        _star_ring("isf_rim", 1.10, 0.92, 8, 0.56, 0.64, m["turquoise"]),
        _star_ring("isf_wat1", 0.88, 0.72, 8, 0.44, 0.50, m["water"]),
        # Central fluted stem + upper scalloped marble bowl + brass finial spout
        revolve_profile("isf_stem", [(0.24, 0.12), (0.20, 0.34), (0.14, 0.68), (0.18, 0.98), (0.12, 1.06)], segments=20, mat=m["marble_white"]),
        revolve_profile("isf_bowl", [(0.14, 1.02), (0.48, 1.16), (0.56, 1.28), (0.52, 1.32), (0.44, 1.20), (0.12, 1.10)], segments=24, mat=m["marble_white"]),
        revolve_profile("isf_wat2", [(0.0, 1.22), (0.46, 1.22)], segments=20, mat=m["water"]),
        revolve_profile("isf_fin", [(0.08, 1.22), (0.06, 1.44), (0.10, 1.54), (0.0, 1.66)], segments=14, mat=m["brass"]),
    ]
    # 4 subtle arched water stream ribbons
    for i in range(4):
        a = (i / 4) * math.tau + 0.39
        ca, sa = math.cos(a), math.sin(a)
        p.append(make_tube_along_points(f"isf_st_{i}", [(ca * 0.48, sa * 0.48, 1.24), (ca * 0.66, sa * 0.66, 0.98), (ca * 0.74, sa * 0.74, 0.48)], radii=0.014, sides=6, mat=m["water"]))
    return join_objects(p, "is_fountain")


def build_is_screen() -> bpy.types.Object:
    m = is_mats()
    p = [
        make_beveled_box("issc_b", (1.60, 0.08, 0.12), (0.0, 0.0, 0.06), bevel=0.008, segments=1, mat=m["cedar"]),
        make_beveled_box("issc_t", (1.60, 0.08, 0.12), (0.0, 0.0, 2.04), bevel=0.008, segments=1, mat=m["cedar"]),
    ]
    for sx in (-0.76, 0.0, 0.76):
        p.append(make_beveled_box(f"issc_p_{sx}", (0.08, 0.08, 2.10), (sx, 0.0, 1.05), bevel=0.006, segments=1, mat=m["cedar"]))
    # Turned wooden mashrabiya lattice bars
    for i in range(5):
        z = 0.36 + i * 0.36
        p.append(make_beveled_box(f"issc_h_{i}", (1.46, 0.04, 0.032), (0.0, 0.0, z), bevel=0.004, segments=1, mat=m["cedar"]))
    for i in range(7):
        x = -0.60 + i * 0.20
        p.append(make_beveled_box(f"issc_v_{i}", (0.032, 0.04, 1.88), (x, 0.0, 1.05), bevel=0.004, segments=1, mat=m["cedar"]))
    return join_objects(p, "is_screen")


def build_is_lantern(size: str = "m") -> bpy.types.Object:
    m = is_mats()
    sc = {"s": 0.72, "m": 1.0, "l": 1.28}[size]
    p = [
        revolve_profile(f"isl_{size}_ch", [(0.015, 0.65 * sc), (0.015, 1.15 * sc)], segments=6, mat=m["brass"]),
        revolve_profile(f"isl_{size}_bd", [(0.0, 0.02), (0.06 * sc, 0.14 * sc), (0.20 * sc, 0.32 * sc), (0.16 * sc, 0.56 * sc), (0.06 * sc, 0.68 * sc)], segments=8, mat=m["brass"]),
        revolve_profile(f"isl_{size}_gl", [(0.0, 0.18 * sc), (0.14 * sc, 0.34 * sc), (0.12 * sc, 0.50 * sc), (0.0, 0.56 * sc)], segments=8, mat=m["glow"]),
    ]
    return join_objects(p, f"is_lantern_{size}")


def build_is_astrolabe() -> bpy.types.Object:
    m = is_mats()
    p = [
        revolve_profile("isat_b", [(0.16, 0.0), (0.14, 0.05), (0.05, 0.14), (0.03, 0.26)], segments=14, mat=m["cedar"]),
        revolve_profile("isat_th", [(0.0, -0.025), (0.06, 0.0), (0.0, 0.025)], segments=10, mat=m["brass"]),
    ]
    p[-1].rotation_euler.x = math.pi * 0.5
    p[-1].location = (0.0, 0.0, 0.76)
    for r, thick in ((0.22, 0.016), (0.14, 0.012)):
        pts = [(math.cos(a) * r, 0.0, 0.50 + math.sin(a) * r) for a in (k * math.tau / 20 for k in range(21))]
        p.append(make_tube_along_points(f"isat_r_{r:.2f}", pts, radii=thick, sides=6, mat=m["gold"], use_nurbs=False))
    p.append(make_beveled_box("isat_al", (0.38, 0.022, 0.022), (0.0, -0.02, 0.50), bevel=0.004, segments=1, mat=m["brass"]))
    p[-1].rotation_euler.y = 0.65
    return join_objects(p, "is_astrolabe")


def build_is_vase_pair() -> bpy.types.Object:
    m = is_mats()
    p = []
    for sx, mat in ((-0.26, m["turquoise"]), (0.26, m["cobalt"])):
        u = revolve_profile(f"isvp_{sx}", [(0.10, 0.0), (0.12, 0.08), (0.07, 0.16), (0.20, 0.42), (0.19, 0.62), (0.09, 0.78), (0.13, 0.96), (0.11, 0.98)], segments=20, mat=mat)
        u.location = (sx, 0.0, 0.0)
        p.append(u)
        r = revolve_profile(f"isvr_{sx}", [(0.095, 0.88), (0.138, 0.96)], segments=20, mat=m["gold"])
        r.location = (sx, 0.0, 0.0)
        p.append(r)
    return join_objects(p, "is_vase_pair")


def build_is_table() -> bpy.types.Object:
    m = is_mats()
    p = [
        _star_ring("istb_top", 0.46, 0.42, 8, 0.46, 0.52, m["cedar"]),
        _star_ring("istb_in", 0.30, 0.24, 8, 0.51, 0.53, m["brass"]),
    ]
    for i in range(8):
        a = (i / 8) * math.tau
        leg = make_beveled_box(f"istb_l_{i}", (0.055, 0.055, 0.46), (math.cos(a) * 0.34, math.sin(a) * 0.34, 0.23), bevel=0.008, segments=1, mat=m["cedar"])
        p.append(leg)
    # Brass tea tray & teapot
    p.append(revolve_profile("istb_tr", [(0.0, 0.53), (0.24, 0.53), (0.26, 0.56)], segments=16, mat=m["brass"]))
    p.append(revolve_profile("istb_tp", [(0.05, 0.56), (0.08, 0.64), (0.04, 0.72), (0.02, 0.76), (0.0, 0.78)], segments=12, mat=m["gold"]))
    return join_objects(p, "is_table")


def build_is_cushions() -> bpy.types.Object:
    m = is_mats()
    return join_objects([
        make_beveled_box("iscu_1", (0.58, 0.58, 0.16), (-0.18, 0.0, 0.08), bevel=0.055, segments=2, mat=m["cushion"]),
        make_beveled_box("iscu_2", (0.52, 0.52, 0.15), (0.24, 0.06, 0.18), bevel=0.050, segments=2, mat=m["carpet_r"]),
    ], "is_cushions")


def build_is_carpet() -> bpy.types.Object:
    m = is_mats()
    return join_objects([
        make_beveled_box("iscp_b", (2.4, 1.6, 0.018), (0.0, 0.0, 0.009), bevel=0.004, segments=1, mat=m["carpet_r"]),
        make_beveled_box("iscp_i", (2.0, 1.2, 0.022), (0.0, 0.0, 0.011), bevel=0.003, segments=1, mat=m["cobalt"]),
        _star_ring("iscp_m", 0.36, 0.22, 8, 0.018, 0.028, m["gold"]),
    ], "is_carpet")


def build_is_palm() -> bpy.types.Object:
    m = is_mats()
    p = [
        revolve_profile("ispl_pot", [(0.20, 0.0), (0.28, 0.44), (0.30, 0.52), (0.26, 0.54)], segments=16, mat=m["turquoise"]),
        make_tube_along_points("ispl_tr", [(0.0, 0.0, 0.46), (0.05, 0.02, 1.15), (-0.02, 0.0, 1.88)], radii=[0.072, 0.055, 0.044], sides=8, mat=m["cedar"]),
    ]
    for i in range(8):
        a = (i / 8) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        p.append(make_tube_along_points(f"ispl_fr_{i}", [(0.0, 0.0, 1.86), (ca * 0.48, sa * 0.48, 2.08 + (i % 2) * 0.14), (ca * 0.88, sa * 0.88, 1.72)], radii=[0.042, 0.068, 0.012], sides=6, mat=m["foliage"]))
    return join_objects(p, "is_palm")


def build_is_jasmine() -> bpy.types.Object:
    m = is_mats()
    p = [revolve_profile("isj_pot", [(0.14, 0.0), (0.20, 0.34), (0.22, 0.38)], segments=14, mat=m["cobalt"])]
    for i, (cx, cy, cz, cr) in enumerate(((0.0, 0.0, 0.56, 0.22), (0.14, 0.10, 0.50, 0.16), (-0.14, -0.06, 0.52, 0.17))):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=cr)
        me = bpy.data.meshes.new(f"isj_f_{i}")
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(f"isj_f_{i}", me)
        o.location = (cx, cy, cz)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(m["foliage"])
        set_smooth(o, 50.0)
        p.append(o)
    return join_objects(p, "is_jasmine")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material, inner_mat: bpy.types.Material) -> bpy.types.Object:
    w, h, bw, dp = 1.20, 0.90, 0.082, 0.060
    hw, hh = w * 0.5, h * 0.5
    p = [
        make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.008, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.008, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.008, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.008, segments=1, mat=bar_mat),
    ]
    for sx in (-hw + 0.042, hw - 0.042):
        for sz in (-hh + 0.042, hh - 0.042):
            st = _star_ring(f"{asset_id}_s_{sx:.2f}_{sz:.2f}", 0.065, 0.036, 8, -0.042, 0.042, inner_mat)
            st.rotation_euler.x = math.pi * 0.5
            st.location = (sx, -0.006, sz)
            p.append(st)
    return join_objects(p, asset_id)


def main() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
    mf = is_mats
    specs = [
        ("is_arcade", build_is_arcade, "arch", (0.0, 0.0, 1.3)),
        ("is_dado", build_is_dado, "arch", (0.0, 0.0, 0.2)),
        ("is_muqarnas_corner", build_is_muqarnas_corner, "arch", (0.0, 0.0, 0.2)),
        ("is_cornice", build_is_cornice, "arch", (0.0, 0.0, 0.15)),
        ("is_floor", build_is_floor, "arch", (0.0, 0.0, 0.0)),
        ("is_fountain", build_is_fountain, "hero", (0.0, 0.0, 0.5)),
        ("is_screen", build_is_screen, "furniture", (0.0, 0.0, 0.5)),
        ("is_lantern_s", lambda: build_is_lantern("s"), "small", (0.0, 0.0, 0.2)),
        ("is_lantern_m", lambda: build_is_lantern("m"), "small", (0.0, 0.0, 0.25)),
        ("is_lantern_l", lambda: build_is_lantern("l"), "small", (0.0, 0.0, 0.3)),
        ("is_astrolabe", build_is_astrolabe, "small", (0.0, 0.0, 0.25)),
        ("is_vase_pair", build_is_vase_pair, "furniture", (0.0, 0.0, 0.25)),
        ("is_table", build_is_table, "furniture", (0.0, 0.0, 0.25)),
        ("is_cushions", build_is_cushions, "small", (0.0, 0.0, 0.1)),
        ("is_carpet", build_is_carpet, "furniture", (0.0, 0.0, 0.0)),
        ("is_palm", build_is_palm, "furniture", (0.0, 0.0, 0.7)),
        ("is_jasmine", build_is_jasmine, "small", (0.0, 0.0, 0.2)),
        ("is_frame_1", lambda: _build_frame("is_frame_1", mf()["brass"], mf()["turquoise"]), "arch", (0.0, 0.0, 0.2)),
        ("is_frame_2", lambda: _build_frame("is_frame_2", mf()["cedar"], mf()["gold"]), "arch", (0.0, 0.0, 0.2)),
        ("is_frame_3", lambda: _build_frame("is_frame_3", mf()["turquoise"], mf()["brass"]), "arch", (0.0, 0.0, 0.2)),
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
            reference_notes=[f"Islamic Geometric Courtyard B6.10 asset ({aid}); pure geometry only."],
        )
        print(f"{aid.upper()}_DONE", meta["lod0_tris"], meta["lod0_kb"], meta["lod1_tris"], meta["lod1_kb"], meta["budget_ok"])


if __name__ == "__main__":
    main()
