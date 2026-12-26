"""One-command build of all 16 Starry Night (B6.14, prefix `sn_`) assets.
NO imitation of any painting; readable deep indigo, midnight, warm gold.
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

THEME_ID = "starry-night"
GLB_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_OUT_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID


def pigment(name: str, hex_color: str, roughness: float = 0.50, metallic: float = 0.0, emissive: float = 0.0) -> bpy.types.Material:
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


def sn_mats() -> dict[str, bpy.types.Material]:
    return {
        "indigo": pigment("SN_INDIGO", "#2A3358", 0.65),
        "midnight": pigment("SN_MIDNIGHT", "#1B2340", 0.35),
        "gold": get_material("M_GOLD"),
        "brass": get_material("M_BRASS"),
        "silver": pigment("SN_SILVER", "#D0D6E2", 0.22, 0.90),
        "wood": get_material("M_WALNUT"),
        "star": pigment("SN_STAR", "#FFE69C", 0.20, 0.0, 0.95),
        "moon": pigment("SN_MOON", "#E6E8F0", 0.72, 0.0, 0.28),
        "cloud": pigment("SN_CLOUD", "#4A5886", 0.92),
        "glass": pigment("SN_GLASS", "#8DA8DC", 0.16, 0.0, 0.24),
    }


def build_sn_arch() -> bpy.types.Object:
    m = sn_mats()
    hw, dh = 1.10, 2.38
    p = []
    for sx in (-1.0, 1.0):
        p.append(make_beveled_box(f"sna_j_{sx}", (0.24, 0.38, dh), (sx * (hw + 0.12), 0.0, dh * 0.5), bevel=0.010, segments=1, mat=m["indigo"]))
        p.append(make_beveled_box(f"sna_s_{sx}", (0.045, 0.42, dh), (sx * (hw + 0.02), 0.0, dh * 0.5), bevel=0.006, segments=1, mat=m["silver"]))
    pts = [(math.cos(i / 20 * math.pi) * (hw + 0.10), 0.0, dh + math.sin(i / 20 * math.pi) * 0.76) for i in range(21)]
    p.append(make_tube_along_points("sna_ar", pts, radii=0.11, sides=8, mat=m["indigo"], use_nurbs=False))
    p.append(make_tube_along_points("sna_sl", pts, radii=0.036, sides=6, mat=m["silver"], use_nurbs=False))
    return join_objects(p, "sn_arch")


def build_sn_column() -> bpy.types.Object:
    m = sn_mats()
    p = [
        make_beveled_box("snc_b", (0.58, 0.58, 0.24), (0.0, 0.0, 0.12), bevel=0.012, segments=1, mat=m["midnight"]),
        revolve_profile("snc_s", [(0.16, 0.24), (0.14, 3.88)], segments=16, mat=m["indigo"]),
        revolve_profile("snc_c", [(0.14, 3.88), (0.28, 4.18), (0.30, 4.24)], segments=16, mat=m["silver"]),
    ]
    for i in range(4):
        a = (i / 4) * math.tau
        st = make_beveled_box(f"snc_st_{i}", (0.10, 0.10, 0.10), (math.cos(a) * 0.24, math.sin(a) * 0.24, 4.06), bevel=0.014, mat=m["star"])
        st.rotation_euler.y = math.pi * 0.25
        p.append(st)
    return join_objects(p, "sn_column")


def build_sn_floor() -> bpy.types.Object:
    m = sn_mats()
    p = [make_beveled_box("snfl_b", (3.0, 3.0, 0.06), (0.0, 0.0, 0.03), bevel=0.0, segments=1, mat=m["midnight"])]
    pts = [(-0.9, -0.4, 0.068), (-0.2, 0.3, 0.068), (0.5, -0.2, 0.068), (0.95, 0.55, 0.068)]
    p.append(make_tube_along_points("snfl_cn", pts, radii=0.016, sides=6, mat=m["gold"], use_nurbs=False))
    for i, (sx, sy, sz) in enumerate(pts):
        s = revolve_profile(f"snfl_s_{i}", [(0.0, 0.062), (0.07, 0.068), (0.0, 0.075)], segments=8, mat=m["star"])
        s.location = (sx, sy, 0.0)
        p.append(s)
    return join_objects(p, "sn_floor")


def build_sn_balustrade() -> bpy.types.Object:
    m = sn_mats()
    p = [
        make_beveled_box("snba_b", (1.6, 0.18, 0.10), (0.0, 0.0, 0.05), bevel=0.008, segments=1, mat=m["indigo"]),
        make_beveled_box("snba_t", (1.6, 0.20, 0.08), (0.0, 0.0, 0.80), bevel=0.010, segments=1, mat=m["silver"]),
    ]
    for i in range(6):
        p.append(revolve_profile(f"snba_p_{i}", [(0.032, 0.10), (0.026, 0.76)], segments=8, mat=m["silver"]))
        p[-1].location = (-0.65 + i * 0.26, 0.0, 0.0)
    return join_objects(p, "sn_balustrade")


def build_sn_clouds() -> bpy.types.Object:
    m = sn_mats()
    p = []
    for i, (cx, cy, cz, rx) in enumerate(((-0.5, 0.0, 0.16, 0.56), (0.1, 0.2, 0.22, 0.68), (0.65, -0.1, 0.18, 0.48))):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=rx)
        for v in bm.verts:
            v.co.z *= 0.34
        me = bpy.data.meshes.new(f"sncl_{i}")
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(f"sncl_{i}", me)
        o.location = (cx, cy, cz)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(m["cloud"])
        set_smooth(o, 60.0)
        p.append(o)
    return join_objects(p, "sn_clouds")


def build_sn_orrery() -> bpy.types.Object:
    """HERO (B6.14): 2.2 m celestial brass planetary orrery on indigo marble plinth."""
    m = sn_mats()
    p = [
        make_beveled_box("sno_p1", (0.96, 0.96, 0.22), (0.0, 0.0, 0.11), bevel=0.014, mat=m["midnight"]),
        make_beveled_box("sno_p2", (0.78, 0.78, 0.42), (0.0, 0.0, 0.43), bevel=0.012, mat=m["indigo"]),
        revolve_profile("sno_st", [(0.18, 0.64), (0.08, 0.98), (0.06, 1.38)], segments=18, mat=m["brass"]),
    ]
    # Central glowing Sun
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=12, radius=0.20)
    me = bpy.data.meshes.new("sno_sun")
    bm.to_mesh(me)
    bm.free()
    sun = bpy.data.objects.new("sno_sun", me)
    sun.location = (0.0, 0.0, 1.56)
    bpy.context.scene.collection.objects.link(sun)
    sun.data.materials.append(m["star"])
    set_smooth(sun, 60.0)
    p.append(sun)
    # 5 concentric tilted orbital brass rings with planets
    orbits = [(0.38, 0.45, 0.048, m["silver"]), (0.54, 1.9, 0.062, m["glass"]), (0.70, 3.6, 0.072, m["gold"]), (0.86, 5.1, 0.058, m["silver"]), (1.02, 1.1, 0.095, m["brass"])]
    for i, (rad, ang, pr, pmat) in enumerate(orbits):
        pts = [(math.cos(a) * rad, math.sin(a) * rad, 1.56) for a in (k * math.tau / 28 for k in range(29))]
        p.append(make_tube_along_points(f"sno_o_{i}", pts, radii=0.012, sides=6, mat=m["brass"], use_nurbs=False))
        px, py = math.cos(ang) * rad, math.sin(ang) * rad
        p.append(make_tube_along_points(f"sno_a_{i}", [(0.0, 0.0, 1.56), (px, py, 1.56)], radii=0.008, sides=4, mat=m["gold"]))
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=pr)
        me = bpy.data.meshes.new(f"sno_pl_{i}")
        bm.to_mesh(me)
        bm.free()
        pl = bpy.data.objects.new(f"sno_pl_{i}", me)
        pl.location = (px, py, 1.56)
        bpy.context.scene.collection.objects.link(pl)
        pl.data.materials.append(pmat)
        set_smooth(pl, 55.0)
        p.append(pl)
    return join_objects(p, "sn_orrery")


def build_sn_moon() -> bpy.types.Object:
    m = sn_mats()
    p = [revolve_profile("snm_st", [(0.16, 0.0), (0.04, 0.42)], segments=12, mat=m["silver"])]
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=18, v_segments=14, radius=0.42)
    me = bpy.data.meshes.new("snm_orb")
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new("snm_orb", me)
    o.location = (0.0, 0.0, 0.84)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m["moon"])
    set_smooth(o, 60.0)
    p.append(o)
    return join_objects(p, "sn_moon")


def build_sn_telescope() -> bpy.types.Object:
    m = sn_mats()
    p = []
    for i in range(3):
        a = (i / 3) * math.tau
        p.append(make_tube_along_points(f"snt_l_{i}", [(math.cos(a) * 0.36, math.sin(a) * 0.36, 0.02), (0.0, 0.0, 1.18)], radii=0.022, sides=6, mat=m["wood"]))
    tube = revolve_profile("snt_t", [(0.026, -0.58), (0.056, 0.48), (0.068, 0.56)], segments=14, mat=m["brass"])
    tube.rotation_euler.x = 1.18
    tube.location = (0.0, 0.0, 1.28)
    p.append(tube)
    return join_objects(p, "sn_telescope")


def build_sn_armillary() -> bpy.types.Object:
    m = sn_mats()
    p = [revolve_profile("snar_b", [(0.18, 0.0), (0.06, 0.24), (0.04, 0.52)], segments=14, mat=m["indigo"])]
    for rot in ((0.0, 0.0, 0.0), (0.0, math.pi * 0.5, 0.0), (0.65, 0.45, 0.0)):
        pts = [(math.cos(a) * 0.26, math.sin(a) * 0.26, 0.0) for a in (k * math.tau / 20 for k in range(21))]
        r = make_tube_along_points(f"snar_r_{rot[0]:.2f}", pts, radii=0.014, sides=6, mat=m["gold"], use_nurbs=False)
        r.rotation_euler = rot
        r.location = (0.0, 0.0, 0.78)
        p.append(r)
    return join_objects(p, "sn_armillary")


def build_sn_lanterns() -> bpy.types.Object:
    m = sn_mats()
    p = []
    for i, (x, y, z) in enumerate(((-0.22, 0.0, 0.34), (0.22, 0.14, 0.62), (0.0, -0.14, 0.90))):
        ln = revolve_profile(f"snln_{i}", [(0.0, z - 0.12), (0.12, z), (0.08, z + 0.16), (0.0, z + 0.20)], segments=10, mat=m["star"])
        ln.location = (x, y, 0.0)
        p.append(ln)
    return join_objects(p, "sn_lanterns")


def build_sn_bench() -> bpy.types.Object:
    m = sn_mats()
    return join_objects([
        make_beveled_box("snbe_s", (1.60, 0.48, 0.08), (0.0, 0.0, 0.44), bevel=0.018, mat=m["indigo"]),
        make_beveled_box("snbe_l1", (0.10, 0.42, 0.42), (-0.64, 0.0, 0.21), bevel=0.010, mat=m["silver"]),
        make_beveled_box("snbe_l2", (0.10, 0.42, 0.42), (0.64, 0.0, 0.21), bevel=0.010, mat=m["silver"]),
    ], "sn_bench")


def build_sn_star_chart_table() -> bpy.types.Object:
    m = sn_mats()
    return join_objects([
        revolve_profile("snst_b", [(0.26, 0.0), (0.09, 0.28), (0.08, 0.72)], segments=14, mat=m["indigo"]),
        revolve_profile("snst_t", [(0.0, 0.72), (0.58, 0.72), (0.58, 0.78), (0.0, 0.78)], segments=20, mat=m["gold"]),
        revolve_profile("snst_m", [(0.0, 0.782), (0.52, 0.782)], segments=20, mat=m["midnight"]),
    ], "sn_star_chart_table")


def build_sn_hourglass() -> bpy.types.Object:
    m = sn_mats()
    return join_objects([
        revolve_profile("snhg_b", [(0.16, 0.0), (0.16, 0.06)], segments=14, mat=m["brass"]),
        revolve_profile("snhg_t", [(0.16, 0.74), (0.16, 0.80)], segments=14, mat=m["brass"]),
        revolve_profile("snhg_g", [(0.12, 0.06), (0.12, 0.26), (0.025, 0.40), (0.12, 0.54), (0.12, 0.74)], segments=16, mat=m["glass"]),
    ], "sn_hourglass")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material, star_mat: bpy.types.Material) -> bpy.types.Object:
    w, h, bw, dp = 1.20, 0.90, 0.056, 0.052
    hw, hh = w * 0.5, h * 0.5
    p = [
        make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.006, segments=1, mat=bar_mat),
    ]
    for sx in (-hw + 0.03, hw - 0.03):
        for sz in (-hh + 0.03, hh - 0.03):
            p.append(make_beveled_box(f"{asset_id}_st_{sx:.2f}_{sz:.2f}", (0.055, dp + 0.015, 0.055), (sx, -0.005, sz), bevel=0.008, mat=star_mat))
    return join_objects(p, asset_id)


import enrich_part2


def main() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
    mf = sn_mats
    specs = [
        ("sn_arch", build_sn_arch, "arch", (0.0, 0.0, 1.3)),
        ("sn_column", build_sn_column, "arch", (0.0, 0.0, 1.8)),
        ("sn_floor", build_sn_floor, "arch", (0.0, 0.0, 0.0)),
        ("sn_balustrade", build_sn_balustrade, "arch", (0.0, 0.0, 0.2)),
        ("sn_clouds", build_sn_clouds, "small", (0.0, 0.0, 0.1)),
        ("sn_orrery", build_sn_orrery, "hero", (0.0, 0.0, 0.7)),
        ("sn_moon", build_sn_moon, "statue", (0.0, 0.0, 0.4)),
        ("sn_telescope", build_sn_telescope, "furniture", (0.0, 0.0, 0.5)),
        ("sn_armillary", build_sn_armillary, "small", (0.0, 0.0, 0.3)),
        ("sn_lanterns", build_sn_lanterns, "small", (0.0, 0.0, 0.3)),
        ("sn_bench", build_sn_bench, "furniture", (0.0, 0.0, 0.15)),
        ("sn_star_chart_table", build_sn_star_chart_table, "furniture", (0.0, 0.0, 0.3)),
        ("sn_hourglass", build_sn_hourglass, "small", (0.0, 0.0, 0.2)),
        ("sn_frame_1", lambda: _build_frame("sn_frame_1", mf()["silver"], mf()["star"]), "arch", (0.0, 0.0, 0.2)),
        ("sn_frame_2", lambda: _build_frame("sn_frame_2", mf()["gold"], mf()["star"]), "arch", (0.0, 0.0, 0.2)),
        ("sn_frame_3", lambda: _build_frame("sn_frame_3", mf()["midnight"], mf()["silver"]), "arch", (0.0, 0.0, 0.2)),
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
            reference_notes=[f"Starry Night B6.14 asset ({aid}); readable indigo, no painting copy."],
        )
        print(f"{aid.upper()}_DONE", meta["lod0_tris"], meta["lod0_kb"], meta["lod1_tris"], meta["lod1_kb"], meta["budget_ok"])

    enrich_part2.main()


if __name__ == "__main__":
    main()
