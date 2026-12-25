"""
T-EGY-009..013 — Egyptian Temple Props, Furniture & Date Palm (`props.py`).
  - egy_jars           (small)     — 4 lidded limestone jars (0.45 m) w/ stylized animal/human lids
  - egy_brazier        (furniture) — 1.35 m bronze tripod brazier w/ paw feet, glowing embers & flame plumes
  - egy_bench          (furniture) — 1.55x0.55x0.48 m cedar bench w/ lion-paw legs, linen cushion & gold mounts
  - egy_baskets        (small)     — 3 coiled woven reed baskets w/ polychrome rings
  - egy_offering_table (furniture) — 1.05x0.65x0.78 m carved sandstone offering table w/ spout & bowls
  - egy_boat_model     (small)     — 0.90 m curved papyrus solar boat on cedar cradle stand
  - egy_palm           (furniture) — 2.40 m date palm in painted octagonal sandstone planter tub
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

from common import GLB_OUT_DIR, PROOF_OUT_DIR, egy_materials, ensure_dirs, get_pigment_material, make_extruded_polygon
from phase9_lib.materials import get_material
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, revolve_profile, set_smooth
from phase9_lib.statues import build_sculpted_limb


def _make_emissive_flame_mat(name: str, hex_col: str, strength: float = 2.6) -> bpy.types.Material:
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = get_pigment_material(name, hex_col, roughness=0.45, bump_strength=0.0)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Emission Color"].default_value = bsdf.inputs["Base Color"].default_value if not bsdf.inputs["Base Color"].is_linked else (1.0, 0.42, 0.08, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def build_egy_jars() -> bpy.types.Object:
    mats = egy_materials()
    limestone = get_material("M_LIMESTONE")
    cedar = get_material("M_CEDAR")
    gold = mats["gold"]
    turq = mats["turquoise"]
    parts: list[bpy.types.Object] = []

    # Stepped cedar & sandstone presentation tray
    parts.append(make_beveled_box("jars_tray_a", (0.98, 0.36, 0.036), (0.0, 0.0, 0.018), bevel=0.008, mat=cedar))
    parts.append(make_beveled_box("jars_tray_b", (0.94, 0.32, 0.014), (0.0, 0.0, 0.043), bevel=0.004, mat=gold))

    jar_prof = [
        (0.055, 0.050), (0.058, 0.068), (0.068, 0.140),
        (0.086, 0.255), (0.090, 0.315), (0.076, 0.348), (0.058, 0.362),
    ]
    kinds = ("falcon", "jackal", "baboon", "human")
    for idx, kind in enumerate(kinds):
        jx = -0.34 + idx * 0.226
        jar = revolve_profile(f"jar_body_{idx}", jar_prof, segments=16, mat=limestone, cap_bottom=True, cap_top=True)
        jar.location = (jx, 0.0, 0.0)
        parts.append(jar)
        collar = revolve_profile(f"jar_col_{idx}", [(0.062, 0.348), (0.078, 0.355), (0.074, 0.368), (0.056, 0.368)], segments=14, mat=turq if idx % 2 == 0 else gold)
        collar.location = (jx, 0.0, 0.0)
        parts.append(collar)

        # Stylized sculpted animal/human lid perched cleanly at z = 0.362..0.45 m
        lid_base = revolve_profile(f"jar_lid_{idx}", [(0.062, 0.364), (0.054, 0.405), (0.036, 0.438), (0.0, 0.452)], segments=12, mat=limestone)
        lid_base.location = (jx, 0.0, 0.0)
        parts.append(lid_base)
        if kind == "falcon":
            beak = make_extruded_polygon(f"jar_beak_{idx}", [(-0.014, 0.01), (0.014, 0.01), (0.008, -0.018), (0.0, -0.026), (-0.008, -0.018)], 0.036, (jx, -0.055, 0.415), mat=gold, bevel=0.003)
            parts.append(beak)
        elif kind == "jackal":
            for sx in (-1.0, 1.0):
                parts.append(make_beveled_box(f"jar_ear_{idx}_{sx}", (0.014, 0.012, 0.052), (jx + sx * 0.026, 0.0, 0.458), bevel=0.003, mat=mats["lapis"]))
            parts.append(make_beveled_box(f"jar_snout_{idx}", (0.024, 0.048, 0.020), (jx, -0.064, 0.406), bevel=0.005, mat=limestone))
        elif kind == "baboon":
            parts.append(make_beveled_box(f"jar_crest_{idx}", (0.068, 0.048, 0.044), (jx, 0.005, 0.430), bevel=0.014, mat=mats["sandstone_dark"]))
        else:
            parts.append(make_beveled_box(f"jar_nemes_{idx}", (0.092, 0.058, 0.052), (jx, 0.014, 0.422), bevel=0.012, mat=mats["cobalt"]))

    return join_objects(parts, "egy_jars")


def build_egy_brazier() -> bpy.types.Object:
    mats = egy_materials()
    bronze = get_material("M_BRONZE")
    gold = mats["gold"]
    flame_a = _make_emissive_flame_mat("EGY_FLAME_INNER", "#FFD26A", strength=3.0)
    flame_b = _make_emissive_flame_mat("EGY_FLAME_OUTER", "#FF7F2A", strength=2.2)
    parts: list[bpy.types.Object] = []

    # Circular base foot ring
    ring = revolve_profile("brz_ring_base", [(0.24, 0.00), (0.31, 0.00), (0.31, 0.045), (0.24, 0.045)], segments=20, mat=bronze)
    parts.append(ring)

    # 3 gracefully curved bronze tripod legs ending in paw feet
    for i in range(3):
        ang = (i / 3) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (ca * 0.29, sa * 0.29, 0.03),
            (ca * 0.24, sa * 0.24, 0.34),
            (ca * 0.14, sa * 0.14, 0.68),
            (ca * 0.24, sa * 0.24, 0.96),
        ]
        parts.append(build_sculpted_limb(f"brz_leg_{i}", pts, [(0.036, 0.036), (0.026, 0.026), (0.024, 0.024), (0.032, 0.032)], segments=10, mat=bronze))
        parts.append(make_beveled_box(f"brz_paw_{i}", (0.075, 0.095, 0.048), (ca * 0.30, sa * 0.30, 0.024), bevel=0.014, mat=gold))

    # Central lotus-collar stabilizer ring
    mid_ring = revolve_profile("brz_ring_mid", [(0.115, 0.64), (0.165, 0.65), (0.165, 0.70), (0.115, 0.71)], segments=18, mat=gold)
    parts.append(mid_ring)

    # Hammered wide fire bowl (z = 0.88..1.14 m)
    bowl_prof = [
        (0.0, 0.88), (0.12, 0.90), (0.26, 0.98), (0.33, 1.07),
        (0.35, 1.13), (0.30, 1.14), (0.27, 1.09), (0.16, 1.02), (0.0, 1.00),
    ]
    parts.append(revolve_profile("brz_bowl", bowl_prof, segments=24, mat=bronze, cap_bottom=True))
    parts.append(revolve_profile("brz_rim", [(0.31, 1.11), (0.365, 1.125), (0.355, 1.15), (0.30, 1.14)], segments=24, mat=gold))

    # Glowing ember mound + sculpted warm layered flame plumes (height ~1.35 m)
    ember = revolve_profile("brz_ember", [(0.24, 1.05), (0.20, 1.12), (0.10, 1.17), (0.0, 1.18)], segments=14, mat=flame_b)
    parts.append(ember)
    for fi, (fx, fy, fh, fr, fmat) in enumerate([
        (0.0, 0.0, 0.28, 0.075, flame_a),
        (-0.07, 0.03, 0.20, 0.055, flame_b),
        (0.07, -0.04, 0.22, 0.055, flame_b),
    ]):
        f_obj = revolve_profile(f"brz_flame_{fi}", [(fr, 1.12), (fr * 0.92, 1.19), (fr * 0.48, 1.12 + fh * 0.72), (0.0, 1.12 + fh)], segments=10, mat=fmat)
        f_obj.location = (fx, fy, 0.0)
        parts.append(f_obj)

    return join_objects(parts, "egy_brazier")


def build_egy_bench() -> bpy.types.Object:
    mats = egy_materials()
    cedar = get_material("M_CEDAR")
    linen = get_material("M_LINEN")
    gold = mats["gold"]
    parts: list[bpy.types.Object] = []

    # 4 sculpted tapered lion-paw legs + gold ankle cuffs
    for sx in (-0.64, 0.64):
        for sy in (-0.21, 0.21):
            pts = [(sx, sy, 0.035), (sx * 0.99, sy * 0.94, 0.20), (sx * 0.98, sy * 0.98, 0.36)]
            parts.append(build_sculpted_limb(f"bch_leg_{sx:.2f}_{sy:.2f}", pts, [(0.036, 0.042), (0.028, 0.032), (0.040, 0.044)], segments=10, mat=cedar))
            parts.append(make_beveled_box(f"bch_paw_{sx:.2f}_{sy:.2f}", (0.078, 0.098, 0.046), (sx, sy * 1.08, 0.023), bevel=0.014, mat=gold))

    # Joinery frame rails & gold corner brackets
    parts.append(make_beveled_box("bch_rail_frame", (1.48, 0.52, 0.085), (0.0, 0.0, 0.375), bevel=0.012, mat=cedar))
    for sx in (-0.70, 0.70):
        for sy in (-0.23, 0.23):
            parts.append(make_beveled_box(f"bch_br_{sx:.2f}_{sy:.2f}", (0.095, 0.075, 0.092), (sx, sy, 0.375), bevel=0.008, mat=gold))

    # Woven linen seat cushion with curved crown & piping
    parts.append(make_beveled_box("bch_cushion", (1.42, 0.48, 0.095), (0.0, 0.0, 0.455), bevel=0.032, segments=2, mat=linen))
    for sy in (-0.235, 0.235):
        parts.append(make_beveled_box(f"bch_pipe_{sy:.2f}", (1.38, 0.018, 0.018), (0.0, sy, 0.432), bevel=0.006, mat=mats["ochre"]))
    parts.append(make_beveled_box("bch_band_mid", (0.28, 0.49, 0.098), (0.0, 0.0, 0.455), bevel=0.018, mat=mats["turquoise"]))

    return join_objects(parts, "egy_bench")


def build_egy_baskets() -> bpy.types.Object:
    mats = egy_materials()
    linen = get_material("M_LINEN")
    parts: list[bpy.types.Object] = []

    specs = [
        (-0.26, 0.02, 0.14, 0.16, 0.44, True, mats["ochre"]),
        (0.10, -0.06, 0.16, 0.19, 0.28, False, mats["turquoise"]),
        (0.32, 0.14, 0.11, 0.13, 0.32, False, mats["cobalt"]),
    ]
    for i, (x, y, rb, rt, h, lidded, band_mat) in enumerate(specs):
        prof = [(0.0, 0.0), (rb, 0.0), (rt, h * 0.55), (rt * 0.90, h), (rt * 0.78, h), (rt * 0.78, h * 0.85)]
        b = revolve_profile(f"bsk_{i}", prof, segments=16, mat=linen, cap_bottom=True)
        b.location = (x, y, 0.0)
        parts.append(b)
        ring = revolve_profile(f"bsk_r_{i}", [(rt * 0.96, h * 0.50), (rt * 1.03, h * 0.58), (rt * 1.01, h * 0.68), (rt * 0.95, h * 0.62)], segments=16, mat=band_mat)
        ring.location = (x, y, 0.0)
        parts.append(ring)
        if lidded:
            lid = revolve_profile(f"bsk_lid_{i}", [(rt * 0.98, h), (rt * 0.72, h + 0.07), (0.04, h + 0.12), (0.0, h + 0.14)], segments=14, mat=band_mat)
            lid.location = (x, y, 0.0)
            parts.append(lid)

    return join_objects(parts, "egy_baskets")


def build_egy_offering_table() -> bpy.types.Object:
    mats = egy_materials()
    terracotta = get_material("M_TERRACOTTA")
    parts: list[bpy.types.Object] = []

    # Stepped cavetto sandstone pedestal
    parts.append(make_beveled_box("ot_base", (0.72, 0.52, 0.14), (0.0, 0.0, 0.07), bevel=0.016, mat=mats["sandstone_dark"]))
    parts.append(make_beveled_box("ot_stem", (0.48, 0.36, 0.48), (0.0, 0.0, 0.38), bevel=0.018, mat=mats["sandstone"]))
    parts.append(make_beveled_box("ot_band", (0.52, 0.40, 0.06), (0.0, 0.0, 0.48), bevel=0.008, mat=mats["lapis"]))
    parts.append(make_beveled_box("ot_top", (1.06, 0.66, 0.12), (0.0, 0.0, 0.68), bevel=0.016, mat=mats["sandstone"]))
    parts.append(make_beveled_box("ot_spout", (0.22, 0.18, 0.09), (0.0, -0.39, 0.675), bevel=0.010, mat=mats["sandstone_dark"]))
    parts.append(make_beveled_box("ot_trim", (1.08, 0.68, 0.028), (0.0, 0.0, 0.725), bevel=0.005, mat=mats["gold"]))

    # Two shallow offering bowls resting on top
    for i, (bx, bmat) in enumerate(((-0.28, terracotta), (0.28, mats["turquoise"]))):
        bowl = revolve_profile(f"ot_bowl_{i}", [(0.0, 0.74), (0.08, 0.74), (0.14, 0.79), (0.15, 0.82), (0.13, 0.82), (0.11, 0.78), (0.0, 0.76)], segments=16, mat=bmat, cap_bottom=True)
        bowl.location = (bx, 0.02, 0.0)
        parts.append(bowl)

    return join_objects(parts, "egy_offering_table")


def build_egy_boat_model() -> bpy.types.Object:
    mats = egy_materials()
    cedar = get_material("M_CEDAR")
    gold = mats["gold"]
    turq = mats["turquoise"]
    parts: list[bpy.types.Object] = []

    # Cedar cradle display stand
    parts.append(make_beveled_box("bt_base", (0.22, 0.62, 0.036), (0.0, 0.0, 0.018), bevel=0.008, mat=cedar))
    for sy in (-0.18, 0.18):
        parts.append(make_beveled_box(f"bt_cradle_{sy:.2f}", (0.12, 0.045, 0.095), (0.0, sy, 0.082), bevel=0.008, mat=gold))

    # Curved papyrus-style Nile boat hull sweeping into upturned lotus prow & stern
    hull_pts = [
        (0.0, -0.45, 0.25), (0.0, -0.40, 0.16), (0.0, -0.26, 0.115),
        (0.0, 0.0, 0.11), (0.0, 0.26, 0.115), (0.0, 0.40, 0.16), (0.0, 0.45, 0.25),
    ]
    hull_r = [
        (0.026, 0.026), (0.034, 0.028), (0.068, 0.038),
        (0.082, 0.042), (0.068, 0.038), (0.034, 0.028), (0.026, 0.026),
    ]
    parts.append(build_sculpted_limb("bt_hull", hull_pts, hull_r, segments=12, mat=cedar))

    # Gold upturned lotus prow & stern finials
    for sy in (-0.45, 0.45):
        fin = revolve_profile(f"bt_fin_{sy:.2f}", [(0.022, 0.24), (0.042, 0.29), (0.046, 0.33), (0.0, 0.32)], segments=12, mat=gold)
        fin.location = (0.0, sy, 0.0)
        parts.append(fin)

    # Central painted deck canopy pavilion
    parts.append(make_beveled_box("bt_deck", (0.14, 0.26, 0.04), (0.0, 0.0, 0.155), bevel=0.006, mat=mats["sandstone"]))
    for sx in (-0.055, 0.055):
        for sy in (-0.095, 0.095):
            parts.append(make_beveled_box(f"bt_post_{sx:.2f}_{sy:.2f}", (0.012, 0.012, 0.14), (sx, sy, 0.235), bevel=0.002, mat=gold))
    parts.append(make_beveled_box("bt_roof", (0.155, 0.26, 0.032), (0.0, 0.0, 0.31), bevel=0.008, mat=turq))
    parts.append(make_beveled_box("bt_roof_g", (0.165, 0.27, 0.014), (0.0, 0.0, 0.332), bevel=0.003, mat=gold))

    return join_objects(parts, "egy_boat_model")


def build_egy_palm() -> bpy.types.Object:
    mats = egy_materials()
    cedar = get_material("M_CEDAR")
    foliage = get_material("M_FOLIAGE")
    parts: list[bpy.types.Object] = []

    # Painted octagonal sandstone planter tub (z = 0.0..0.58 m)
    tub = revolve_profile(
        "plm_tub",
        [(0.0, 0.0), (0.26, 0.0), (0.34, 0.50), (0.37, 0.56), (0.31, 0.58), (0.29, 0.50), (0.0, 0.48)],
        segments=8,
        mat=mats["sandstone"],
        cap_bottom=True,
    )
    parts.append(tub)
    parts.append(revolve_profile("plm_band", [(0.295, 0.32), (0.328, 0.36), (0.342, 0.46), (0.310, 0.48)], segments=8, mat=mats["turquoise"]))
    parts.append(revolve_profile("plm_soil", [(0.0, 0.50), (0.29, 0.50)], segments=8, mat=mats["mortar"], cap_top=True))

    # Gently curving ringed date palm trunk (z = 0.48..1.98 m)
    trunk_pts = [
        (0.0, 0.0, 0.48), (0.04, 0.02, 0.88), (0.06, 0.04, 1.28),
        (0.03, 0.02, 1.66), (0.0, 0.0, 1.98),
    ]
    trunk_r = [(0.115, 0.115), (0.098, 0.098), (0.088, 0.088), (0.080, 0.080), (0.072, 0.072)]
    parts.append(build_sculpted_limb("plm_trunk", trunk_pts, trunk_r, segments=10, mat=cedar))

    # 12 gracefully arching sculpted palm fronds (7 smooth spine points per frond)
    for fi in range(12):
        tier = 0 if fi < 5 else 1
        ang = (fi / (5 if tier == 0 else 7)) * math.tau + tier * 0.42
        ca, sa = math.cos(ang), math.sin(ang)
        reach = 0.78 if tier == 0 else 1.02
        peak = 0.40 if tier == 0 else 0.24
        end_drop = 0.06 if tier == 0 else -0.32
        frond_pts = []
        frond_r = []
        for si in range(7):
            t = si / 6.0
            dist = reach * t
            z = 1.96 + peak * math.sin(t * math.pi * 0.85) + end_drop * (t ** 2.2)
            frond_pts.append((ca * dist, sa * dist, z))
            w = 0.026 + 0.082 * math.sin(t * math.pi)
            frond_r.append((w, 0.011))
        parts.append(build_sculpted_limb(f"plm_frond_{fi}", frond_pts, frond_r, segments=8, mat=foliage))

    return join_objects(parts, "egy_palm")


def main(only: set[str] | None = None) -> None:
    ensure_dirs()
    builders = [
        ("egy_jars", build_egy_jars, "small", (0.0, 0.0, 0.12)),
        ("egy_brazier", build_egy_brazier, "furniture", (0.0, 0.0, 0.42)),
        ("egy_bench", build_egy_bench, "furniture", (0.0, 0.0, 0.08)),
        ("egy_baskets", build_egy_baskets, "small", (0.0, 0.0, 0.10)),
        ("egy_offering_table", build_egy_offering_table, "furniture", (0.0, 0.0, 0.25)),
        ("egy_boat_model", build_egy_boat_model, "small", (0.0, 0.0, 0.10)),
        ("egy_palm", build_egy_palm, "furniture", (0.0, 0.0, 0.65)),
    ]
    for aid, fn, cls, off in builders:
        if only and aid not in only:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        obj = fn()
        meta = export_asset_pipeline(
            obj,
            asset_id=aid,
            theme_id="egyptian-temple",
            asset_class=cls,
            glb_out_dir=GLB_OUT_DIR,
            proof_out_dir=PROOF_OUT_DIR,
            bake_maps=True,
            closeup_target_offset=off,
            samples=16,
            reference_notes=[f"Original Egyptian Temple stylized-realism asset ({aid}) following Part B6.9."],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
