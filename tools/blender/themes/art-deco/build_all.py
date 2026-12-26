"""One-command build of all 16 Art Deco (B6.7, prefix `ad_`) assets."""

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

THEME_ID = "art-deco"
GLB_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_OUT_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID


def pigment(name: str, hex_color: str, roughness: float = 0.45, metallic: float = 0.0, emissive: float = 0.0) -> bpy.types.Material:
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


def ad_mats() -> dict[str, bpy.types.Material]:
    return {
        "teal": pigment("AD_TEAL", "#173F3F", 0.30),
        "ivory": pigment("AD_IVORY", "#E8DFC8", 0.35),
        "black": pigment("AD_BLACK", "#161616", 0.22),
        "brass": get_material("M_BRASS"),
        "gold": get_material("M_GOLD"),
        "bronze": get_material("M_BRONZE"),
        "emerald": get_material("M_VELVET_GREEN"),
        "glow": pigment("AD_GLOW", "#FFE4B0", 0.20, 0.0, 0.70),
        "mirror": pigment("AD_MIRROR", "#D8E0E4", 0.08, 0.96),
    }


def build_ad_floor() -> bpy.types.Object:
    m = ad_mats()
    # Solid black & ivory fan/chevron inlay w/ 12 cm brass border (NO thin line geometry)
    p = [make_beveled_box("adf_b", (3.0, 3.0, 0.06), (0.0, 0.0, 0.03), bevel=0.0, segments=1, mat=m["black"])]
    for i in range(-1, 2):
        for j in range(-1, 2):
            if (i + j) % 2 == 0:
                p.append(make_beveled_box(f"adf_t_{i}_{j}", (0.76, 0.76, 0.015), (i * 0.80, j * 0.80, 0.065), bevel=0.0, segments=1, mat=m["ivory"]))
    for sy in (-1.42, 1.42):
        p.append(make_beveled_box(f"adf_by_{sy}", (3.0, 0.14, 0.018), (0.0, sy, 0.066), bevel=0.0, segments=1, mat=m["brass"]))
    for sx in (-1.42, 1.42):
        p.append(make_beveled_box(f"adf_bx_{sx}", (0.14, 2.72, 0.018), (sx, 0.0, 0.066), bevel=0.0, segments=1, mat=m["brass"]))
    return join_objects(p, "ad_floor")


def build_ad_wall() -> bpy.types.Object:
    m = ad_mats()
    p = [
        make_beveled_box("adw_main", (3.0, 0.20, 4.4), (0.0, 0.0, 2.2), bevel=0.004, segments=1, mat=m["teal"]),
        make_beveled_box("adw_base", (3.0, 0.24, 0.20), (0.0, 0.0, 0.10), bevel=0.006, segments=1, mat=m["black"]),
        make_beveled_box("adw_trim", (3.0, 0.25, 0.06), (0.0, 0.0, 0.23), bevel=0.004, segments=1, mat=m["brass"]),
    ]
    for sx in (-1.0, 0.0, 1.0):
        p.append(make_beveled_box(f"adw_fl_{sx}", (0.08, 0.24, 3.8), (sx, 0.0, 2.2), bevel=0.004, segments=1, mat=m["brass"]))
    return join_objects(p, "ad_wall")


def build_ad_ceiling() -> bpy.types.Object:
    m = ad_mats()
    # 3-step ziggurat ceiling with cove glow
    p = [
        make_beveled_box("adc_s1", (3.0, 3.0, 0.10), (0.0, 0.0, 0.05), bevel=0.006, segments=1, mat=m["teal"]),
        make_beveled_box("adc_s2", (2.3, 2.3, 0.10), (0.0, 0.0, 0.15), bevel=0.006, segments=1, mat=m["ivory"]),
        make_beveled_box("adc_s3", (1.6, 1.6, 0.10), (0.0, 0.0, 0.25), bevel=0.006, segments=1, mat=m["glow"]),
    ]
    return join_objects(p, "ad_ceiling")


def build_ad_column() -> bpy.types.Object:
    m = ad_mats()
    # Fluted Art Deco column with stepped fan capital (4.4 m tall)
    p = [
        make_beveled_box("adcol_b1", (0.76, 0.76, 0.24), (0.0, 0.0, 0.12), bevel=0.010, segments=1, mat=m["black"]),
        make_beveled_box("adcol_b2", (0.64, 0.64, 0.18), (0.0, 0.0, 0.33), bevel=0.008, segments=1, mat=m["brass"]),
        revolve_profile("adcol_sh", [(0.24, 0.42), (0.21, 3.74)], segments=16, mat=m["teal"]),
    ]
    for i in range(8):
        ang = (i / 8) * math.tau
        rib = make_beveled_box(f"adcol_r_{i}", (0.036, 0.04, 3.24), (math.cos(ang) * 0.225, math.sin(ang) * 0.225, 2.08), bevel=0.004, segments=1, mat=m["brass"])
        rib.rotation_euler.z = ang + math.pi * 0.5
        p.append(rib)
    # Stepped Art Deco fan capital
    p.append(make_beveled_box("adcol_c1", (0.58, 0.58, 0.18), (0.0, 0.0, 3.83), bevel=0.008, segments=1, mat=m["brass"]))
    p.append(make_beveled_box("adcol_c2", (0.74, 0.74, 0.20), (0.0, 0.0, 4.02), bevel=0.010, segments=1, mat=m["ivory"]))
    p.append(make_beveled_box("adcol_c3", (0.86, 0.86, 0.18), (0.0, 0.0, 4.21), bevel=0.010, segments=1, mat=m["black"]))
    p.append(make_beveled_box("adcol_c4", (0.90, 0.90, 0.08), (0.0, 0.0, 4.36), bevel=0.008, segments=1, mat=m["brass"]))
    return join_objects(p, "ad_column")


def build_ad_door() -> bpy.types.Object:
    m = ad_mats()
    hw, dh = 1.12, 2.55
    p = []
    for sx in (-1.0, 1.0):
        p.append(make_beveled_box(f"add_j1_{sx}", (0.20, 0.44, dh), (sx * (hw + 0.10), 0.0, dh * 0.5), bevel=0.006, segments=1, mat=m["black"]))
        p.append(make_beveled_box(f"add_j2_{sx}", (0.14, 0.48, dh + 0.18), (sx * (hw + 0.26), 0.0, (dh + 0.18) * 0.5), bevel=0.006, segments=1, mat=m["brass"]))
    # Stepped ziggurat transom + radiating brass sunburst rays
    p.append(make_beveled_box("add_l1", (2.88, 0.46, 0.24), (0.0, 0.0, dh + 0.12), bevel=0.006, segments=1, mat=m["black"]))
    p.append(make_beveled_box("add_l2", (2.30, 0.50, 0.24), (0.0, 0.0, dh + 0.36), bevel=0.006, segments=1, mat=m["brass"]))
    p.append(make_beveled_box("add_l3", (1.60, 0.52, 0.22), (0.0, 0.0, dh + 0.59), bevel=0.006, segments=1, mat=m["ivory"]))
    for i in range(7):
        ang = math.radians(-60 + i * 20)
        ray = make_beveled_box(f"add_r_{i}", (0.036, 0.56, 0.46), (math.sin(ang) * 0.36, 0.0, dh + 0.36 + math.cos(ang) * 0.18), bevel=0.003, segments=1, mat=m["gold"])
        ray.rotation_euler.y = ang
        p.append(ray)
    return join_objects(p, "ad_door")


def build_ad_dancer() -> bpy.types.Object:
    """B6.7 HERO fallback: 2.0 m tiered Art Deco stepped brass & ivory fountain-vase on black marble."""
    m = ad_mats()
    p = [
        make_beveled_box("addn_p1", (0.86, 0.86, 0.18), (0.0, 0.0, 0.09), bevel=0.010, segments=1, mat=m["black"]),
        make_beveled_box("addn_p2", (0.72, 0.72, 0.22), (0.0, 0.0, 0.29), bevel=0.008, segments=1, mat=m["brass"]),
        make_beveled_box("addn_p3", (0.60, 0.60, 0.20), (0.0, 0.0, 0.50), bevel=0.008, segments=1, mat=m["black"]),
        revolve_profile("addn_v1", [(0.22, 0.60), (0.34, 0.88), (0.28, 1.12), (0.44, 1.24), (0.36, 1.28)], segments=20, mat=m["ivory"]),
        revolve_profile("addn_v2", [(0.16, 1.26), (0.26, 1.48), (0.38, 1.62), (0.30, 1.66)], segments=20, mat=m["brass"]),
        revolve_profile("addn_v3", [(0.10, 1.64), (0.18, 1.84), (0.06, 2.00), (0.0, 2.06)], segments=16, mat=m["gold"]),
    ]
    for i in range(6):
        ang = (i / 6) * math.tau
        fin = make_beveled_box(f"addn_f_{i}", (0.05, 0.16, 0.62), (math.cos(ang) * 0.28, math.sin(ang) * 0.28, 0.96), bevel=0.006, segments=1, mat=m["gold"])
        fin.rotation_euler.z = ang + math.pi * 0.5
        p.append(fin)
    return join_objects(p, "ad_dancer")


def build_ad_gazelles() -> bpy.types.Object:
    m = ad_mats()
    p = [
        make_beveled_box("adgz_pl", (1.12, 0.48, 0.18), (0.0, 0.0, 0.09), bevel=0.010, segments=1, mat=m["black"]),
        make_beveled_box("adgz_pt", (1.00, 0.38, 0.05), (0.0, 0.0, 0.205), bevel=0.006, segments=1, mat=m["brass"]),
    ]
    for sx, y_off, z_lift in ((-0.16, -0.06, 0.0), (0.14, 0.07, 0.08)):
        # Sleek leaping bronze gazelle torso (streamlined Art Deco arc)
        body = make_tube_along_points(
            f"adgz_b_{sx}",
            [(sx - 0.28, y_off, 0.38 + z_lift), (sx - 0.08, y_off, 0.56 + z_lift), (sx + 0.16, y_off, 0.62 + z_lift), (sx + 0.26, y_off, 0.78 + z_lift)],
            radii=[0.044, 0.062, 0.054, 0.030],
            sides=10,
            mat=m["bronze"],
        )
        p.append(body)
        # Rear legs & forward tucked leaping legs connecting cleanly to plinth
        p.append(make_tube_along_points(f"adgz_rl_{sx}", [(sx - 0.22, y_off, 0.42 + z_lift), (sx - 0.32, y_off, 0.22)], radii=[0.022, 0.012], sides=6, mat=m["bronze"]))
        p.append(make_tube_along_points(f"adgz_fl_{sx}", [(sx + 0.12, y_off, 0.62 + z_lift), (sx + 0.27, y_off, 0.44 + z_lift), (sx + 0.20, y_off, 0.22)], radii=[0.022, 0.015, 0.012], sides=6, mat=m["bronze"]))
        # Tapered head + twin swept curved Art Deco brass horns
        hd = make_tube_along_points(f"adgz_h_{sx}", [(sx + 0.24, y_off, 0.79 + z_lift), (sx + 0.36, y_off, 0.77 + z_lift)], radii=[0.032, 0.016], sides=8, mat=m["gold"])
        p.append(hd)
        for hy in (-0.018, 0.018):
            p.append(make_tube_along_points(f"adgz_hn_{sx}_{hy}", [(sx + 0.23, y_off + hy, 0.82 + z_lift), (sx + 0.14, y_off + hy, 0.96 + z_lift), (sx + 0.06, y_off + hy, 0.98 + z_lift)], radii=[0.010, 0.007, 0.004], sides=6, mat=m["gold"]))
    return join_objects(p, "ad_gazelles")


def build_ad_mirror() -> bpy.types.Object:
    m = ad_mats()
    p = []
    for i in range(16):
        ang = (i / 16) * math.tau
        ln = 0.24 if i % 2 == 0 else 0.16
        r = make_beveled_box(f"adm_r_{i}", (0.032, 0.028, ln), (math.cos(ang) * (0.34 + ln * 0.4), 0.0, 0.55 + math.sin(ang) * (0.34 + ln * 0.4)), bevel=0.004, segments=1, mat=m["gold"])
        r.rotation_euler.y = ang + math.pi * 0.5
        p.append(r)
    disc = revolve_profile("adm_m", [(0.0, -0.02), (0.34, 0.0), (0.0, 0.02)], segments=20, mat=m["mirror"])
    disc.rotation_euler.x = math.pi * 0.5
    disc.location = (0.0, 0.0, 0.55)
    p.append(disc)
    return join_objects(p, "ad_mirror")


def build_ad_sconce() -> bpy.types.Object:
    m = ad_mats()
    p = [
        make_beveled_box("ads_1", (0.28, 0.10, 0.18), (0.0, 0.0, 0.12), bevel=0.008, segments=1, mat=m["brass"]),
        make_beveled_box("ads_2", (0.38, 0.12, 0.16), (0.0, 0.0, 0.24), bevel=0.008, segments=1, mat=m["glow"]),
        make_beveled_box("ads_3", (0.48, 0.14, 0.12), (0.0, 0.0, 0.36), bevel=0.008, segments=1, mat=m["ivory"]),
    ]
    return join_objects(p, "ad_sconce")


def build_ad_chandelier() -> bpy.types.Object:
    m = ad_mats()
    p = [
        revolve_profile("adch_c", [(0.0, 0.96), (0.16, 0.96), (0.04, 0.88), (0.04, 0.56)], segments=12, mat=m["brass"]),
        revolve_profile("adch_t1", [(0.0, 0.18), (0.22, 0.22), (0.22, 0.54)], segments=16, mat=m["glow"]),
        revolve_profile("adch_t2", [(0.34, 0.38), (0.36, 0.38), (0.36, 0.62), (0.34, 0.62)], segments=16, mat=m["ivory"]),
        revolve_profile("adch_r1", [(0.24, 0.36), (0.38, 0.36), (0.38, 0.40), (0.24, 0.40)], segments=16, mat=m["brass"]),
    ]
    return join_objects(p, "ad_chandelier")


def build_ad_settee() -> bpy.types.Object:
    m = ad_mats()
    p = [
        make_beveled_box("adst_b", (1.68, 0.72, 0.22), (0.0, 0.0, 0.28), bevel=0.032, mat=m["emerald"]),
        make_beveled_box("adst_tr", (1.72, 0.74, 0.08), (0.0, 0.0, 0.14), bevel=0.010, mat=m["brass"]),
    ]
    for i in range(5):
        bx = -0.64 + i * 0.32
        p.append(make_beveled_box(f"adst_ch_{i}", (0.30, 0.18, 0.48), (bx, 0.26, 0.60), bevel=0.045, segments=2, mat=m["emerald"]))
    for sx in (-0.74, 0.74):
        p.append(make_beveled_box(f"adst_l_{sx}", (0.06, 0.56, 0.10), (sx, 0.0, 0.05), bevel=0.008, mat=m["brass"]))
    return join_objects(p, "ad_settee")


def build_ad_cart() -> bpy.types.Object:
    m = ad_mats()
    p = [
        make_beveled_box("adct_1", (0.78, 0.46, 0.04), (0.0, 0.0, 0.24), bevel=0.006, mat=m["black"]),
        make_beveled_box("adct_2", (0.78, 0.46, 0.04), (0.0, 0.0, 0.72), bevel=0.006, mat=m["ivory"]),
    ]
    for sx in (-0.36, 0.36):
        for sy in (-0.20, 0.20):
            p.append(revolve_profile(f"adct_p_{sx}_{sy}", [(0.018, 0.06), (0.018, 0.80)], segments=8, mat=m["brass"]))
            p[-1].location = (sx, sy, 0.0)
            w = revolve_profile(f"adct_w_{sx}_{sy}", [(0.0, -0.018), (0.055, 0.0), (0.0, 0.018)], segments=10, mat=m["brass"])
            w.rotation_euler.x = math.pi * 0.5
            w.location = (sx, sy, 0.055)
            p.append(w)
    return join_objects(p, "ad_cart")


def build_ad_urn_pair() -> bpy.types.Object:
    m = ad_mats()
    p = []
    for sx in (-0.28, 0.28):
        u = revolve_profile(f"adup_{sx}", [(0.11, 0.0), (0.14, 0.10), (0.09, 0.24), (0.20, 0.48), (0.16, 0.68), (0.19, 0.76)], segments=10, mat=m["teal"])
        u.location = (sx, 0.0, 0.0)
        p.append(u)
        r = revolve_profile(f"adur_{sx}", [(0.16, 0.68), (0.21, 0.74), (0.19, 0.78)], segments=10, mat=m["brass"])
        r.location = (sx, 0.0, 0.0)
        p.append(r)
    return join_objects(p, "ad_urn_pair")


def _build_frame(asset_id: str, bar_mat: bpy.types.Material, inner_mat: bpy.types.Material) -> bpy.types.Object:
    w, h, bw, dp = 1.20, 0.90, 0.088, 0.064
    hw, hh = w * 0.5, h * 0.5
    p = [
        make_beveled_box(f"{asset_id}_t", (w, dp, bw), (0.0, 0.0, hh - bw * 0.5), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_b", (w, dp, bw), (0.0, 0.0, -hh + bw * 0.5), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_l", (bw, dp, h - bw * 2), (-hw + bw * 0.5, 0.0, 0.0), bevel=0.006, segments=1, mat=bar_mat),
        make_beveled_box(f"{asset_id}_r", (bw, dp, h - bw * 2), (hw - bw * 0.5, 0.0, 0.0), bevel=0.006, segments=1, mat=bar_mat),
    ]
    for sx in (-hw + 0.044, hw - 0.044):
        for sz in (-hh + 0.044, hh - 0.044):
            p.append(make_beveled_box(f"{asset_id}_c_{sx:.2f}_{sz:.2f}", (0.10, dp + 0.018, 0.10), (sx, -0.006, sz), bevel=0.006, segments=1, mat=inner_mat))
    return join_objects(p, asset_id)


import enrich_part2


def main() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
    mf = ad_mats
    specs = [
        ("ad_floor", build_ad_floor, "arch", False, (0.0, 0.0, 0.0)),
        ("ad_wall", build_ad_wall, "arch", False, (0.0, 0.0, 0.4)),
        ("ad_ceiling", build_ad_ceiling, "arch", True, (0.0, 0.0, 0.05)),
        ("ad_column", build_ad_column, "arch", False, (0.0, 0.0, 1.8)),
        ("ad_door", build_ad_door, "arch", False, (0.0, 0.0, 1.25)),
        ("ad_dancer", build_ad_dancer, "hero", False, (0.0, 0.0, 0.55)),
        ("ad_gazelles", build_ad_gazelles, "statue", False, (0.0, 0.0, 0.25)),
        ("ad_mirror", build_ad_mirror, "small", False, (0.0, 0.0, 0.2)),
        ("ad_sconce", build_ad_sconce, "small", False, (0.0, 0.0, 0.1)),
        ("ad_chandelier", build_ad_chandelier, "furniture", False, (0.0, 0.0, 0.25)),
        ("ad_settee", build_ad_settee, "furniture", False, (0.0, 0.0, 0.2)),
        ("ad_cart", build_ad_cart, "furniture", False, (0.0, 0.0, 0.2)),
        ("ad_urn_pair", build_ad_urn_pair, "furniture", False, (0.0, 0.0, 0.25)),
        ("ad_frame_1", lambda: _build_frame("ad_frame_1", mf()["brass"], mf()["gold"]), "arch", False, (0.0, 0.0, 0.2)),
        ("ad_frame_2", lambda: _build_frame("ad_frame_2", mf()["black"], mf()["brass"]), "arch", False, (0.0, 0.0, 0.2)),
        ("ad_frame_3", lambda: _build_frame("ad_frame_3", mf()["ivory"], mf()["brass"]), "arch", False, (0.0, 0.0, 0.2)),
    ]
    for aid, fn, cls, flip, coff in specs:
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
            proof_flip_x_180=flip,
            reference_notes=[f"Art Deco B6.7 asset ({aid})."],
        )
        print(f"{aid.upper()}_DONE", meta)

    enrich_part2.main()


if __name__ == "__main__":
    main()
