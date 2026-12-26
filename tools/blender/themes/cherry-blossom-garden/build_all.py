"""One-command build of all 19 Cherry Blossom Garden (B6.13, prefix `cb_`) assets."""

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
from phase9_lib.statues import build_sculpted_limb

THEME_ID = "cherry-blossom-garden"
GLB_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_OUT_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID


def pigment(name: str, hex_color: str, roughness: float = 0.85, metallic: float = 0.0, emissive: float = 0.0) -> bpy.types.Material:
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


def cb_mats() -> dict[str, bpy.types.Material]:
    return {
        "plaster": pigment("CB_PLASTER", "#F6F1EA", 0.90),
        "grass": pigment("CB_GRASS", "#8FA37A", 0.90),
        "hedge": pigment("CB_HEDGE", "#5F784E", 0.88),
        "blossom_1": pigment("CB_BLOS1", "#E6A4B4", 0.82),
        "blossom_2": pigment("CB_BLOS2", "#F2C6D0", 0.82),
        "blossom_3": pigment("CB_BLOS3", "#D88298", 0.82),
        "vermilion": pigment("CB_VERM", "#B8452F", 0.56),
        "timber": get_material("M_OAK"),
        "bark": get_material("M_WALNUT"),
        "stone": pigment("CB_STONE", "#9A968E", 0.86),
        "bamboo": pigment("CB_BAMBOO", "#7E9458", 0.60),
        "water": get_material("M_WATER"),
        "roof": pigment("CB_ROOF", "#4A4B4E", 0.78),
        "cloth_r": get_material("M_VELVET_RED"),
        "bronze": get_material("M_BRONZE"),
        "glow": pigment("CB_GLOW", "#FFE8B8", 0.25, 0.0, 0.70),
    }


def build_cb_panel() -> bpy.types.Object:
    m = cb_mats()
    return join_objects([
        make_beveled_box("cbp_ft1", (0.14, 0.42, 0.14), (-1.1, 0.0, 0.07), bevel=0.010, segments=1, mat=m["timber"]),
        make_beveled_box("cbp_ft2", (0.14, 0.42, 0.14), (1.1, 0.0, 0.07), bevel=0.010, segments=1, mat=m["timber"]),
        make_beveled_box("cbp_w", (2.8, 0.16, 2.8), (0.0, 0.0, 1.54), bevel=0.010, segments=1, mat=m["plaster"]),
        make_beveled_box("cbp_cap", (3.0, 0.38, 0.16), (0.0, 0.0, 3.02), bevel=0.016, segments=1, mat=m["roof"]),
    ], "cb_panel")


def build_cb_hedge() -> bpy.types.Object:
    m = cb_mats()
    return join_objects([make_beveled_box("cbh", (3.0, 0.68, 1.38), (0.0, 0.0, 0.69), bevel=0.14, segments=2, mat=m["hedge"])], "cb_hedge")


def build_cb_path() -> bpy.types.Object:
    m = cb_mats()
    p = []
    for i, (x, y, rx, ry) in enumerate(((-0.7, -0.5, 0.36, 0.26), (0.0, -0.1, 0.40, 0.28), (0.65, 0.35, 0.34, 0.26), (-0.15, 0.72, 0.38, 0.26))):
        s = revolve_profile(f"cbpa_{i}", [(0.0, 0.0), (rx, 0.0), (rx * 0.96, 0.06), (0.0, 0.065)], segments=12, mat=m["stone"])
        s.scale.y = ry / rx
        s.location = (x, y, 0.0)
        p.append(s)
    return join_objects(p, "cb_path")


def build_cb_fence() -> bpy.types.Object:
    m = cb_mats()
    p = []
    for sx in (-1.0, 0.0, 1.0):
        p.append(revolve_profile(f"cbf_p_{sx}", [(0.045, 0.0), (0.042, 1.12)], segments=8, mat=m["bamboo"]))
        p[-1].location = (sx, 0.0, 0.0)
    for sz in (0.34, 0.86):
        r = revolve_profile(f"cbf_h_{sz:.2f}", [(0.032, -1.1), (0.032, 1.1)], segments=8, mat=m["bamboo"])
        r.rotation_euler.y = math.pi * 0.5
        r.location = (0.0, 0.0, sz)
        p.append(r)
    return join_objects(p, "cb_fence")


def build_cb_arbor() -> bpy.types.Object:
    """Vermilion garden arbor doorway gate (2.2 m clear opening)."""
    m = cb_mats()
    hw, dh = 1.12, 2.55
    p = []
    for sx in (-1.0, 1.0):
        p.append(make_beveled_box(f"cba_pb_{sx}", (0.28, 0.28, 0.22), (sx * (hw + 0.14), 0.0, 0.11), bevel=0.012, segments=1, mat=m["stone"]))
        p.append(revolve_profile(f"cba_p_{sx}", [(0.11, 0.22), (0.095, dh + 0.24)], segments=14, mat=m["vermilion"]))
        p[-1].location = (sx * (hw + 0.14), 0.0, 0.0)
    p.append(make_beveled_box("cba_l1", (2.86, 0.22, 0.14), (0.0, 0.0, dh), bevel=0.010, segments=1, mat=m["vermilion"]))
    p.append(make_beveled_box("cba_l2", (3.24, 0.28, 0.18), (0.0, 0.0, dh + 0.34), bevel=0.014, segments=1, mat=m["vermilion"]))
    p.append(make_beveled_box("cba_cap", (3.32, 0.32, 0.08), (0.0, 0.0, dh + 0.45), bevel=0.010, segments=1, mat=m["roof"]))
    # Blossom accents crowning the arbor beam
    for bx in (-1.1, -0.5, 0.5, 1.1):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.14)
        me = bpy.data.meshes.new(f"cba_bl_{bx}")
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(f"cba_bl_{bx}", me)
        o.location = (bx, 0.0, dh + 0.52)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(m["blossom_1"] if bx > 0 else m["blossom_2"])
        set_smooth(o, 50.0)
        p.append(o)
    return join_objects(p, "cb_arbor")


def build_cb_great_sakura() -> bpy.types.Object:
    """HERO (B6.13): 4.2 m sculpted Great Sakura cherry blossom tree w/ twisted trunk, 3 branch levels & layered pink crown."""
    m = cb_mats()
    p = [
        # Mossy stone root mound + scattered fallen petals disc
        revolve_profile("cbs_mound", [(0.0, 0.14), (0.78, 0.08), (1.06, 0.02), (1.08, 0.0)], segments=18, mat=m["grass"]),
        revolve_profile("cbs_pet", [(0.62, 0.03), (0.98, 0.03), (1.02, 0.015)], segments=16, mat=m["blossom_2"]),
        # Gnarled curving cherry trunk
        make_tube_along_points("cbs_tr", [(0.0, 0.0, 0.06), (0.14, 0.04, 0.85), (-0.08, -0.06, 1.65), (0.04, 0.0, 2.38)], radii=[0.24, 0.17, 0.14, 0.10], sides=10, mat=m["bark"]),
    ]
    # 5 primary boughs arching outward
    boughs = [
        [(0.02, 0.0, 2.15), (0.68, 0.24, 2.58), (1.18, 0.36, 2.86)],
        [(0.0, 0.0, 2.22), (-0.72, 0.18, 2.66), (-1.22, 0.26, 2.94)],
        [(0.02, 0.0, 2.28), (0.28, -0.68, 2.74), (0.48, -1.08, 3.02)],
        [(-0.04, 0.0, 2.30), (-0.34, -0.58, 2.78), (-0.58, -0.96, 3.06)],
        [(0.04, 0.0, 2.34), (0.0, 0.56, 3.12), (0.06, 0.88, 3.44)],
    ]
    blos_mats = [m["blossom_1"], m["blossom_2"], m["blossom_3"]]
    for bi, pts in enumerate(boughs):
        p.append(make_tube_along_points(f"cbs_bg_{bi}", pts, radii=[0.095, 0.060, 0.030], sides=8, mat=m["bark"]))
        tip = pts[-1]
        mid = pts[1]
        for ci, (cx, cy, cz, cr) in enumerate((
            (tip[0], tip[1], tip[2] + 0.16, 0.52),
            (mid[0], mid[1], mid[2] + 0.26, 0.42),
            ((tip[0] + mid[0]) * 0.5, (tip[1] + mid[1]) * 0.5, tip[2] + 0.38, 0.38),
        )):
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=2, radius=cr)
            for v in bm.verts:
                v.co.z *= 0.62
            me = bpy.data.meshes.new(f"cbs_c_{bi}_{ci}")
            bm.to_mesh(me)
            bm.free()
            o = bpy.data.objects.new(f"cbs_c_{bi}_{ci}", me)
            o.location = (cx, cy, cz)
            bpy.context.scene.collection.objects.link(o)
            o.data.materials.append(blos_mats[(bi + ci) % 3])
            set_smooth(o, 50.0)
            p.append(o)
    # Crown apex cloud
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.66)
    for v in bm.verts:
        v.co.z *= 0.56
    me = bpy.data.meshes.new("cbs_top")
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new("cbs_top", me)
    o.location = (0.0, 0.0, 3.62)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m["blossom_2"])
    set_smooth(o, 50.0)
    p.append(o)
    return join_objects(p, "cb_great_sakura")


def build_cb_bridge() -> bpy.types.Object:
    m = cb_mats()
    p = []
    for i in range(9):
        u = (i / 8) * 2.0 - 1.0
        p.append(make_beveled_box(f"cbbr_d_{i}", (0.24, 0.96, 0.06), (u * 0.96, 0.0, 0.14 + (1.0 - u * u) * 0.34), bevel=0.008, segments=1, mat=m["timber"]))
    for sy in (-0.48, 0.48):
        pts = [(u * 1.0, sy, 0.68 + (1.0 - u * u) * 0.36) for u in (-1.0, -0.5, 0.0, 0.5, 1.0)]
        p.append(make_tube_along_points(f"cbbr_r_{sy}", pts, radii=0.036, sides=8, mat=m["vermilion"]))
        for sx in (-0.96, 0.0, 0.96):
            p.append(revolve_profile(f"cbbr_p_{sy}_{sx}", [(0.04, 0.16), (0.04, 0.72), (0.055, 0.76)], segments=8, mat=m["bronze"]))
            p[-1].location = (sx, sy, 0.0)
    return join_objects(p, "cb_bridge")


def build_cb_pond() -> bpy.types.Object:
    m = cb_mats()
    return join_objects([
        revolve_profile("cbpo_r", [(0.86, 0.0), (1.02, 0.0), (1.00, 0.12), (0.86, 0.12)], segments=20, mat=m["stone"]),
        revolve_profile("cbpo_w", [(0.0, 0.08), (0.88, 0.08)], segments=18, mat=m["water"]),
    ], "cb_pond")


def build_cb_pavilion() -> bpy.types.Object:
    m = cb_mats()
    p = [make_beveled_box("cbpv_b", (1.6, 1.6, 0.14), (0.0, 0.0, 0.07), bevel=0.010, segments=1, mat=m["stone"])]
    for sx in (-0.68, 0.68):
        for sy in (-0.68, 0.68):
            p.append(revolve_profile(f"cbpv_p_{sx}_{sy}", [(0.06, 0.14), (0.055, 1.68)], segments=10, mat=m["vermilion"]))
            p[-1].location = (sx, sy, 0.0)
    p.append(make_beveled_box("cbpv_rf", (2.1, 2.1, 0.18), (0.0, 0.0, 1.76), bevel=0.04, segments=2, mat=m["roof"]))
    p.append(make_beveled_box("cbpv_rt", (1.2, 1.2, 0.22), (0.0, 0.0, 1.98), bevel=0.04, segments=2, mat=m["roof"]))
    return join_objects(p, "cb_pavilion")


def build_cb_lantern(variant: str = "a") -> bpy.types.Object:
    m = cb_mats()
    h = {"a": 1.15, "b": 0.90, "c": 1.38}[variant]
    return join_objects([
        make_beveled_box(f"cbl_b_{variant}", (0.34, 0.34, 0.14), (0.0, 0.0, 0.07), bevel=0.012, mat=m["stone"]),
        revolve_profile(f"cbl_s_{variant}", [(0.11, 0.14), (0.09, h * 0.56), (0.16, h * 0.64)], segments=10, mat=m["stone"]),
        make_beveled_box(f"cbl_g_{variant}", (0.20, 0.20, 0.20), (0.0, 0.0, h * 0.74), bevel=0.010, mat=m["glow"]),
        make_beveled_box(f"cbl_r_{variant}", (0.44, 0.44, 0.10), (0.0, 0.0, h * 0.90), bevel=0.022, mat=m["stone"]),
    ], f"cb_lantern_{variant}")


def build_cb_crane_pair() -> bpy.types.Object:
    m = cb_mats()
    p = [make_beveled_box("cbcr_pl", (0.72, 0.38, 0.08), (0.0, 0.0, 0.04), bevel=0.010, mat=m["stone"])]
    for sx, ht in ((-0.16, 1.08), (0.16, 0.92)):
        p.append(make_tube_along_points(f"cbcr_l_{sx}", [(sx, 0.0, 0.08), (sx, 0.0, 0.48)], radii=0.014, sides=6, mat=m["bronze"]))
        p.append(build_sculpted_limb(f"cbcr_b_{sx}", [(sx - 0.14, 0.0, 0.50), (sx, 0.0, 0.54), (sx + 0.12, 0.0, 0.62)], [(0.04, 0.04), (0.08, 0.07), (0.05, 0.05)], segments=10, mat=m["plaster"]))
        p.append(make_tube_along_points(f"cbcr_n_{sx}", [(sx + 0.10, 0.0, 0.60), (sx + 0.08, 0.0, 0.84), (sx + 0.16, 0.0, ht)], radii=[0.022, 0.014, 0.022], sides=8, mat=m["plaster"]))
        p.append(make_tube_along_points(f"cbcr_bk_{sx}", [(sx + 0.17, 0.0, ht), (sx + 0.28, 0.0, ht - 0.015)], radii=[0.011, 0.002], sides=6, mat=m["vermilion"]))
    return join_objects(p, "cb_crane_pair")


def build_cb_rocks() -> bpy.types.Object:
    m = cb_mats()
    p = []
    for i, (cx, cy, cz, cr) in enumerate(((-0.24, 0.0, 0.18, 0.24), (0.20, 0.08, 0.14, 0.18), (0.02, -0.14, 0.12, 0.15))):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=cr)
        for v in bm.verts:
            v.co.z *= 0.72
        me = bpy.data.meshes.new(f"cbrk_{i}")
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(f"cbrk_{i}", me)
        o.location = (cx, cy, cz)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(m["stone"])
        set_smooth(o, 45.0)
        p.append(o)
    return join_objects(p, "cb_rocks")


def build_cb_grass() -> bpy.types.Object:
    m = cb_mats()
    p = []
    for i in range(6):
        ang = (i / 6) * math.tau
        b = make_beveled_box(f"cbgr_{i}", (0.04, 0.12, 0.34), (math.cos(ang) * 0.12, math.sin(ang) * 0.12, 0.16), bevel=0.010, mat=m["grass"])
        b.rotation_euler.x = 0.25
        b.rotation_euler.z = ang
        p.append(b)
    return join_objects(p, "cb_grass")


def build_cb_bench() -> bpy.types.Object:
    m = cb_mats()
    p = [
        make_beveled_box("cbbe_s", (1.60, 0.48, 0.06), (0.0, 0.0, 0.44), bevel=0.012, mat=m["timber"]),
        make_beveled_box("cbbe_cl", (1.62, 0.50, 0.04), (0.0, 0.0, 0.48), bevel=0.014, mat=m["cloth_r"]),
    ]
    for sx in (-0.64, 0.64):
        p.append(make_beveled_box(f"cbbe_l_{sx}", (0.09, 0.42, 0.42), (sx, 0.0, 0.21), bevel=0.008, mat=m["timber"]))
    return join_objects(p, "cb_bench")


def build_cb_hills() -> bpy.types.Object:
    m = cb_mats()
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=1.0)
    for v in bm.verts:
        v.co.x *= 1.8
        v.co.y *= 1.2
        v.co.z = max(0.0, v.co.z * 0.55)
    me = bpy.data.meshes.new("cbhl")
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new("cbhl", me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(m["grass"])
    set_smooth(o, 55.0)
    return o


def _build_frame(asset_id: str, bar_mat: bpy.types.Material) -> bpy.types.Object:
    w, h, bw, dp = 1.20, 0.90, 0.056, 0.052
    hw, hh = w * 0.5, h * 0.5
    return join_objects([
        make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.006, segments=1, mat=bar_mat),
    ], asset_id)


import enrich_part2


def main() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
    mf = cb_mats
    specs = [
        ("cb_panel", build_cb_panel, "arch", (0.0, 0.0, 0.5)),
        ("cb_hedge", build_cb_hedge, "arch", (0.0, 0.0, 0.2)),
        ("cb_path", build_cb_path, "arch", (0.0, 0.0, 0.0)),
        ("cb_fence", build_cb_fence, "arch", (0.0, 0.0, 0.2)),
        ("cb_arbor", build_cb_arbor, "arch", (0.0, 0.0, 1.3)),
        ("cb_great_sakura", build_cb_great_sakura, "hero", (0.0, 0.0, 1.2)),
        ("cb_bridge", build_cb_bridge, "furniture", (0.0, 0.0, 0.2)),
        ("cb_pond", build_cb_pond, "furniture", (0.0, 0.0, 0.0)),
        ("cb_pavilion", build_cb_pavilion, "furniture", (0.0, 0.0, 0.6)),
        ("cb_lantern_a", lambda: build_cb_lantern("a"), "small", (0.0, 0.0, 0.3)),
        ("cb_lantern_b", lambda: build_cb_lantern("b"), "small", (0.0, 0.0, 0.25)),
        ("cb_lantern_c", lambda: build_cb_lantern("c"), "small", (0.0, 0.0, 0.35)),
        ("cb_crane_pair", build_cb_crane_pair, "statue", (0.0, 0.0, 0.4)),
        ("cb_rocks", build_cb_rocks, "small", (0.0, 0.0, 0.1)),
        ("cb_grass", build_cb_grass, "small", (0.0, 0.0, 0.1)),
        ("cb_bench", build_cb_bench, "furniture", (0.0, 0.0, 0.15)),
        ("cb_hills", build_cb_hills, "arch", (0.0, 0.0, 0.1)),
        ("cb_frame_1", lambda: _build_frame("cb_frame_1", mf()["timber"]), "arch", (0.0, 0.0, 0.2)),
        ("cb_frame_2", lambda: _build_frame("cb_frame_2", mf()["plaster"]), "arch", (0.0, 0.0, 0.2)),
        ("cb_frame_3", lambda: _build_frame("cb_frame_3", mf()["vermilion"]), "arch", (0.0, 0.0, 0.2)),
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
            reference_notes=[f"Cherry Blossom Garden B6.13 asset ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta["lod0_tris"], meta["lod0_kb"], meta["lod1_tris"], meta["lod1_kb"], meta["budget_ok"])

    enrich_part2.main()


if __name__ == "__main__":
    main()
