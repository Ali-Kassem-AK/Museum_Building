"""One-command build of all 18 Moroccan Riad (B6.12, prefix `mr_`) assets.
NO statues per B6.12.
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

THEME_ID = "moroccan-riad"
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


def mr_mats() -> dict[str, bpy.types.Material]:
    return {
        "rose": pigment("MR_ROSE", "#C97B5A", 0.86),
        "green": pigment("MR_GREEN", "#2F6B55", 0.22),
        "saffron": pigment("MR_SAFFRON", "#D9992B", 0.25),
        "majorelle": pigment("MR_MAJORELLE", "#2F4FA8", 0.28),
        "plaster": pigment("MR_PLASTER", "#F2EAE0", 0.90),
        "cedar": get_material("M_CEDAR"),
        "brass": get_material("M_BRASS"),
        "gold": get_material("M_GOLD"),
        "leather": get_material("M_LEATHER"),
        "marble_white": get_material("M_MARBLE_WHITE"),
        "water": get_material("M_WATER"),
        "foliage": get_material("M_FOLIAGE"),
        "orange": pigment("MR_ORANGE", "#E57A1F", 0.45),
        "glow": pigment("MR_GLOW", "#FFE1A0", 0.25, 0.0, 0.85),
        "silver": pigment("MR_SILVER", "#D8DCE0", 0.14, 0.94),
    }


def build_mr_arch() -> bpy.types.Object:
    m = mr_mats()
    hw, dh = 1.08, 2.26
    p = []
    for sx in (-1.0, 1.0):
        p.append(make_beveled_box(f"mra_p_{sx}", (0.28, 0.42, dh + 1.36), (sx * (hw + 0.26), 0.0, (dh + 1.36) * 0.5), bevel=0.012, segments=1, mat=m["plaster"]))
        sh = revolve_profile(f"mra_c_{sx}", [(0.09, 0.0), (0.09, 0.16), (0.06, 0.26), (0.056, 2.02), (0.085, 2.20)], segments=14, mat=m["marble_white"])
        sh.location = (sx * (hw + 0.08), 0.0, 0.0)
        p.append(sh)
    # Keyhole horseshoe arch curve with scalloped inner beads
    pts = []
    for i in range(25):
        a = math.radians(-28) + (i / 24) * math.radians(236)
        pts.append((math.cos(a) * (hw + 0.02), 0.0, dh + 0.54 + math.sin(a) * 0.78))
    p.append(make_tube_along_points("mra_arch", pts, radii=0.11, sides=8, mat=m["plaster"], use_nurbs=False))
    p.append(make_beveled_box("mra_hdr", (3.0, 0.44, 0.14), (0.0, 0.0, dh + 1.38), bevel=0.008, segments=1, mat=m["green"]))
    return join_objects(p, "mr_arch")


def build_mr_zellige_dado() -> bpy.types.Object:
    m = mr_mats()
    mats_cycle = [m["green"], m["plaster"], m["saffron"], m["majorelle"]]
    p = [make_beveled_box("mrz_bg", (3.0, 0.16, 1.12), (0.0, 0.0, 0.56), bevel=0.0, segments=1, mat=m["plaster"])]
    for ix in range(6):
        for iz in range(2):
            tm = mats_cycle[(ix + iz) % 4]
            p.append(make_beveled_box(f"mrz_{ix}_{iz}", (0.44, 0.035, 0.44), (-1.20 + ix * 0.48, -0.09, 0.32 + iz * 0.48), bevel=0.0, segments=1, mat=tm))
    return join_objects(p, "mr_zellige_dado")


def build_mr_cedar_ceiling() -> bpy.types.Object:
    m = mr_mats()
    p = [make_beveled_box("mrcc_b", (3.0, 3.0, 0.08), (0.0, 0.0, 0.16), bevel=0.0, segments=1, mat=m["cedar"])]
    for i in range(6):
        p.append(make_beveled_box(f"mrcc_r_{i}", (3.0, 0.14, 0.12), (0.0, -1.25 + i * 0.50, 0.06), bevel=0.006, segments=1, mat=m["saffron"] if i % 2 == 0 else m["cedar"]))
    return join_objects(p, "mr_cedar_ceiling")


def build_mr_floor() -> bpy.types.Object:
    m = mr_mats()
    p = [make_beveled_box("mrfl_b", (3.0, 3.0, 0.06), (0.0, 0.0, 0.03), bevel=0.0, segments=1, mat=m["plaster"])]
    for ix in range(-2, 3):
        for iy in range(-2, 3):
            if (ix + iy) % 2 == 0:
                p.append(make_beveled_box(f"mrfl_t_{ix}_{iy}", (0.50, 0.50, 0.014), (ix * 0.56, iy * 0.56, 0.064), bevel=0.004, segments=1, mat=m["green"] if (ix * iy) % 2 == 0 else m["rose"]))
    return join_objects(p, "mr_floor")


def build_mr_door() -> bpy.types.Object:
    m = mr_mats()
    p = [make_beveled_box("mrd_p", (1.60, 0.14, 2.38), (0.0, 0.0, 1.19), bevel=0.012, segments=1, mat=m["cedar"])]
    for sx in (-0.52, -0.18, 0.18, 0.52):
        for sz in (0.45, 0.95, 1.45, 1.95):
            p.append(make_beveled_box(f"mrd_s_{sx}_{sz}", (0.045, 0.18, 0.045), (sx, 0.0, sz), bevel=0.012, segments=1, mat=m["brass"]))
    ring = [(math.cos(a) * 0.09, -0.10, 1.18 + math.sin(a) * 0.09) for a in (k * math.tau / 14 for k in range(15))]
    p.append(make_tube_along_points("mrd_kn", ring, radii=0.014, sides=6, mat=m["gold"], use_nurbs=False))
    return join_objects(p, "mr_door")


def build_mr_wall_fountain() -> bpy.types.Object:
    """HERO (B6.12): 2.8 m tiled zellige niche wall fountain w/ scalloped marble basin & brass spout."""
    m = mr_mats()
    p = [
        make_beveled_box("mrwf_bg", (1.84, 0.34, 2.74), (0.0, 0.12, 1.37), bevel=0.016, segments=1, mat=m["green"]),
        make_beveled_box("mrwf_fr", (2.02, 0.42, 0.16), (0.0, 0.12, 2.76), bevel=0.014, segments=1, mat=m["plaster"]),
    ]
    for sx in (-0.92, 0.92):
        p.append(make_beveled_box(f"mrwf_s_{sx}", (0.20, 0.42, 2.74), (sx, 0.12, 1.37), bevel=0.014, segments=1, mat=m["plaster"]))
    # Central mosaic panel (pure geometric diamonds)
    for ix in (-1, 0, 1):
        for iz in (0, 1, 2):
            d = make_beveled_box(f"mrwf_d_{ix}_{iz}", (0.26, 0.06, 0.26), (ix * 0.44, -0.05, 1.18 + iz * 0.44), bevel=0.006, segments=1, mat=m["majorelle"] if (ix + iz) % 2 == 0 else m["saffron"])
            d.rotation_euler.y = math.pi * 0.25
            p.append(d)
    # Scalloped marble basin & water sheet + brass lion-free spout
    p.append(revolve_profile("mrwf_bas", [(0.42, 0.0), (0.38, 0.46), (0.68, 0.62), (0.72, 0.72), (0.62, 0.72), (0.36, 0.54)], segments=20, mat=m["marble_white"]))
    p[-1].location = (0.0, -0.26, 0.0)
    w = revolve_profile("mrwf_w", [(0.0, 0.66), (0.62, 0.66)], segments=18, mat=m["water"])
    w.location = (0.0, -0.26, 0.0)
    p.append(w)
    p.append(make_tube_along_points("mrwf_sp", [(0.0, -0.04, 1.14), (0.0, -0.22, 1.08)], radii=0.028, sides=8, mat=m["brass"]))
    p.append(make_tube_along_points("mrwf_ws", [(0.0, -0.22, 1.08), (0.0, -0.28, 0.66)], radii=0.016, sides=6, mat=m["water"]))
    return join_objects(p, "mr_wall_fountain")


def build_mr_lantern_star() -> bpy.types.Object:
    m = mr_mats()
    return join_objects([
        revolve_profile("mrls_ch", [(0.012, 0.64), (0.012, 1.12)], segments=6, mat=m["brass"]),
        revolve_profile("mrls_b", [(0.0, 0.08), (0.22, 0.34), (0.22, 0.44), (0.06, 0.66)], segments=8, mat=m["brass"]),
        revolve_profile("mrls_g", [(0.0, 0.22), (0.16, 0.36), (0.12, 0.52), (0.0, 0.58)], segments=8, mat=m["glow"]),
    ], "mr_lantern_star")


def build_mr_pouf() -> bpy.types.Object:
    m = mr_mats()
    return join_objects([revolve_profile("mrpf", [(0.24, 0.0), (0.34, 0.14), (0.32, 0.28), (0.18, 0.36), (0.0, 0.38)], segments=16, mat=m["leather"])], "mr_pouf")


def build_mr_banquette() -> bpy.types.Object:
    m = mr_mats()
    p = [
        make_beveled_box("mrba_b", (1.92, 0.72, 0.34), (0.0, 0.0, 0.17), bevel=0.016, segments=1, mat=m["cedar"]),
        make_beveled_box("mrba_m", (1.88, 0.68, 0.14), (0.0, 0.0, 0.41), bevel=0.032, mat=m["plaster"]),
    ]
    mats_c = [m["green"], m["saffron"], m["majorelle"], m["rose"]]
    for i in range(6):
        c = make_beveled_box(f"mrba_c_{i}", (0.28, 0.14, 0.28), (-0.75 + i * 0.30, 0.24, 0.60), bevel=0.038, segments=2, mat=mats_c[i % 4])
        c.rotation_euler.x = -0.18
        p.append(c)
    return join_objects(p, "mr_banquette")


def build_mr_teatray() -> bpy.types.Object:
    m = mr_mats()
    p = [
        revolve_profile("mrtt_tr", [(0.24, 0.0), (0.32, 0.34), (0.36, 0.38)], segments=16, mat=m["silver"]),
        revolve_profile("mrtt_pot", [(0.06, 0.36), (0.10, 0.46), (0.04, 0.56), (0.07, 0.62), (0.0, 0.68)], segments=14, mat=m["silver"]),
    ]
    for i in range(3):
        a = (i / 3) * math.tau
        gl = revolve_profile(f"mrtt_gl_{i}", [(0.025, 0.36), (0.032, 0.44)], segments=10, mat=m["saffron"] if i % 2 else m["majorelle"])
        gl.location = (math.cos(a) * 0.18, math.sin(a) * 0.18, 0.0)
        p.append(gl)
    return join_objects(p, "mr_teatray")


def build_mr_urns() -> bpy.types.Object:
    m = mr_mats()
    p = []
    for sx, mat in ((-0.26, m["majorelle"]), (0.26, m["saffron"])):
        u = revolve_profile(f"mru_{sx}", [(0.11, 0.0), (0.14, 0.08), (0.08, 0.20), (0.22, 0.48), (0.12, 0.72), (0.15, 0.86)], segments=18, mat=mat)
        u.location = (sx, 0.0, 0.0)
        p.append(u)
    return join_objects(p, "mr_urns")


def build_mr_orange_tree() -> bpy.types.Object:
    m = mr_mats()
    p = [
        revolve_profile("mrot_pot", [(0.18, 0.0), (0.26, 0.46), (0.28, 0.52)], segments=16, mat=m["green"]),
        make_tube_along_points("mrot_tr", [(0.0, 0.0, 0.44), (0.04, 0.0, 0.96), (-0.02, 0.02, 1.38)], radii=[0.052, 0.040, 0.028], sides=8, mat=m["cedar"]),
    ]
    for i, (cx, cy, cz, cr) in enumerate(((0.0, 0.0, 1.62, 0.36), (0.22, 0.14, 1.48, 0.24), (-0.22, -0.10, 1.50, 0.25))):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=cr)
        me = bpy.data.meshes.new(f"mrot_c_{i}")
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(f"mrot_c_{i}", me)
        o.location = (cx, cy, cz)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(m["foliage"])
        set_smooth(o, 50.0)
        p.append(o)
    # Individual ripe citrus fruits
    for fi, (ox, oy, oz) in enumerate(((0.24, -0.22, 1.58), (-0.26, 0.18, 1.54), (0.12, 0.26, 1.72), (-0.10, -0.28, 1.64), (0.30, 0.06, 1.62))):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=0.044)
        me = bpy.data.meshes.new(f"mrot_o_{fi}")
        bm.to_mesh(me)
        bm.free()
        fr = bpy.data.objects.new(f"mrot_o_{fi}", me)
        fr.location = (ox, oy, oz)
        bpy.context.scene.collection.objects.link(fr)
        fr.data.materials.append(m["orange"])
        set_smooth(fr, 60.0)
        p.append(fr)
    return join_objects(p, "mr_orange_tree")


def build_mr_rugs() -> bpy.types.Object:
    m = mr_mats()
    return join_objects([
        make_beveled_box("mrr_b", (2.2, 1.4, 0.018), (0.0, 0.0, 0.009), bevel=0.004, segments=1, mat=m["rose"]),
        make_beveled_box("mrr_i", (1.8, 1.0, 0.022), (0.0, 0.0, 0.011), bevel=0.003, segments=1, mat=m["saffron"]),
        make_beveled_box("mrr_c", (1.2, 0.56, 0.024), (0.0, 0.0, 0.012), bevel=0.003, segments=1, mat=m["majorelle"]),
    ], "mr_rugs")


def build_mr_mirror() -> bpy.types.Object:
    m = mr_mats()
    return join_objects([
        make_beveled_box("mrm_f", (0.72, 0.06, 1.08), (0.0, 0.0, 0.54), bevel=0.016, segments=1, mat=m["cedar"]),
        make_beveled_box("mrm_g", (0.54, 0.07, 0.88), (0.0, -0.005, 0.54), bevel=0.008, segments=1, mat=m["silver"]),
    ], "mr_mirror")


def build_mr_drum() -> bpy.types.Object:
    m = mr_mats()
    p = []
    for sx in (-0.22, 0.22):
        d = revolve_profile(f"mrdr_{sx}", [(0.11, 0.0), (0.08, 0.22), (0.14, 0.36), (0.15, 0.54), (0.13, 0.56)], segments=16, mat=m["rose"])
        d.location = (sx, 0.0, 0.0)
        p.append(d)
        top = revolve_profile(f"mrdr_t_{sx}", [(0.0, 0.56), (0.14, 0.56)], segments=16, mat=m["plaster"])
        top.location = (sx, 0.0, 0.0)
        p.append(top)
    return join_objects(p, "mr_drum")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material, inner_mat: bpy.types.Material) -> bpy.types.Object:
    w, h, bw, dp = 1.20, 0.90, 0.086, 0.062
    hw, hh = w * 0.5, h * 0.5
    return join_objects([
        make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.010, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.010, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.010, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.010, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_it", (w - bw * 1.7, dp + 0.01, 0.022), (0.0, -0.005, hh - bw), bevel=0.004, segments=1, mat=inner_mat),
        make_beveled_box(f"{asset_id}_ib", (w - bw * 1.7, dp + 0.01, 0.022), (0.0, -0.005, -hh + bw), bevel=0.004, segments=1, mat=inner_mat),
    ], asset_id)


import enrich_part2


def main() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
    mf = mr_mats
    specs = [
        ("mr_arch", build_mr_arch, "arch", (0.0, 0.0, 1.3)),
        ("mr_zellige_dado", build_mr_zellige_dado, "arch", (0.0, 0.0, 0.2)),
        ("mr_cedar_ceiling", build_mr_cedar_ceiling, "arch", (0.0, 0.0, 0.05)),
        ("mr_floor", build_mr_floor, "arch", (0.0, 0.0, 0.0)),
        ("mr_door", build_mr_door, "arch", (0.0, 0.0, 0.8)),
        ("mr_wall_fountain", build_mr_wall_fountain, "hero", (0.0, 0.0, 0.6)),
        ("mr_lantern_star", build_mr_lantern_star, "small", (0.0, 0.0, 0.25)),
        ("mr_pouf", build_mr_pouf, "small", (0.0, 0.0, 0.12)),
        ("mr_banquette", build_mr_banquette, "furniture", (0.0, 0.0, 0.2)),
        ("mr_teatray", build_mr_teatray, "small", (0.0, 0.0, 0.2)),
        ("mr_urns", build_mr_urns, "furniture", (0.0, 0.0, 0.25)),
        ("mr_orange_tree", build_mr_orange_tree, "furniture", (0.0, 0.0, 0.6)),
        ("mr_rugs", build_mr_rugs, "furniture", (0.0, 0.0, 0.0)),
        ("mr_mirror", build_mr_mirror, "small", (0.0, 0.0, 0.25)),
        ("mr_drum", build_mr_drum, "small", (0.0, 0.0, 0.18)),
        ("mr_frame_1", lambda: _build_frame("mr_frame_1", mf()["cedar"], mf()["gold"]), "arch", (0.0, 0.0, 0.2)),
        ("mr_frame_2", lambda: _build_frame("mr_frame_2", mf()["brass"], mf()["majorelle"]), "arch", (0.0, 0.0, 0.2)),
        ("mr_frame_3", lambda: _build_frame("mr_frame_3", mf()["green"], mf()["saffron"]), "arch", (0.0, 0.0, 0.2)),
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
            reference_notes=[f"Moroccan Riad B6.12 asset ({aid}); no statues."],
        )
        print(f"{aid.upper()}_DONE", meta["lod0_tris"], meta["lod0_kb"], meta["lod1_tris"], meta["lod1_kb"], meta["budget_ok"])

    enrich_part2.main()


if __name__ == "__main__":
    main()
