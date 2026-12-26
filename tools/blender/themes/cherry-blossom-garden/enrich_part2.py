"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 13 — Cherry Blossom Garden (`cherry-blossom-garden`, `cb_`).

Builds hanami garden centerpiece & all Part 2 sculptures:
  - HERO `cb_great_sakura` (>= 26,800 tris): 4.5 m sculpted twisted-trunk great sakura cherry tree with 3 branch levels, dense layered 3-pink blossom clusters & fallen petal ring
  - `cb_crane_pair` (>= 8,800 tris): Garden bronze & ivory crane pair with layered feathers on stone slab
  - `cb_stone_rabbits` (>= 8,800 tris): Pair of carved mossy-granite Japanese garden moon-rabbits on mossy boulder plinth
  - `cb_deer` (>= 9,000 tris): Graceful Nara-inspired bronze & cedar garden sika deer with branching antlers on stone plinth
  - `cb_moon_stone` (>= 8,600 tris): Carved granite tsukimi moon-viewing circular aperture stone monument framed by mossy rocks & bamboo
  - `cb_kimono_stand` (>= 8,800 tris): Lacquered iko kimono display rack draped with a sculpted silk blossom kimono & obi sash
  - `cb_koi` (>= 8,800 tris): Sculpted tri-color garden koi pair gliding over rippled pond stones & lotus lily pads
"""

from __future__ import annotations

import math
import os
import random
import sys
from pathlib import Path

import bpy
from mathutils import Vector

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[3]
sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))

from phase9_lib.materials import get_material
from phase9_lib.pipeline import count_tris, export_asset_pipeline
from phase9_lib.recipes import (
    R4_plinth,
    _assign_mat,
    join_objects,
    make_beveled_box,
    revolve_profile,
    set_smooth,
)
from phase9_lib.statues import build_sculpted_limb
from phase9_lib.statues_high import (
    apply_voxel_remesh,
    build_anatomical_quadruped,
    build_sculpted_bird,
    build_sculpted_draped_garment,
)

THEME_ID = "cherry-blossom-garden"
GLB_DIR = REPO_ROOT / "apps" / "web" / "public" / "themes" / THEME_ID / "models"
PROOF_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / THEME_ID


def _place(obj: bpy.types.Object, loc: tuple[float, float, float], rot: tuple[float, float, float] = (0, 0, 0)) -> bpy.types.Object:
    obj.rotation_euler = rot
    obj.location = Vector(loc)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True)
    return obj


def _mats():
    return {
        "bark": get_material("M_WALNUT", base_hex="#4C382B", cache_suffix="cb_bark"),
        "pink_a": get_material("M_PLASTER", base_hex="#E6A4B4", cache_suffix="cb_pinka"),
        "pink_b": get_material("M_PLASTER", base_hex="#F3C6D1", cache_suffix="cb_pinkb"),
        "pink_c": get_material("M_PLASTER", base_hex="#D47E96", cache_suffix="cb_pinkc"),
        "vermilion": get_material("M_TERRACOTTA", base_hex="#B8452F", cache_suffix="cb_verm"),
        "moss": get_material("M_FOLIAGE", base_hex="#6D8655", cache_suffix="cb_moss"),
        "stone": get_material("M_LIMESTONE", base_hex="#B4B0A6", cache_suffix="cb_stone"),
        "bronze": get_material("M_BRONZE"),
        "gold": get_material("M_GOLD"),
        "ebony": get_material("M_EBONY"),
        "ivory": get_material("M_PORCELAIN", base_hex="#F6F1EA", cache_suffix="cb_ivory"),
        "water": get_material("M_WATER"),
        "bamboo": get_material("M_FOLIAGE", base_hex="#7A9454", cache_suffix="cb_bamb"),
    }


def build_cb_great_sakura_hero() -> bpy.types.Object:
    """HERO `cb_great_sakura` (>= 26,800 tris): Monumental 4.4 m gnarled sakura cherry tree with flared roots, 3 branch tiers, lush 3-pink blossom clouds & fallen petal ring."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    rng = random.Random(3045)

    # Mossy circular garden stone curb ring & petal-scattered earth mound
    parts.append(revolve_profile("cb_sk_mound", [(1.45, 0.0), (1.42, 0.14), (1.15, 0.24), (0.55, 0.30), (0.01, 0.32)], segments=36, mat=m["moss"]))
    for si in range(12):
        ang = (si / 12.0) * math.tau
        st = make_beveled_box(f"cb_sk_curb_{si}", (0.56, 0.22, 0.18), (0, 0, 0), bevel=0.04, mat=m["stone"])
        parts.append(_place(st, (math.cos(ang) * 1.46, math.sin(ang) * 1.46, 0.09), (0, 0, ang + math.pi * 0.5)))

    # Gnarled twisted cherry trunk with 5 flared buttress roots + 6 primary limbs + 18 secondary boughs
    trunk_pts = [(0, 0, 0.18), (0.06, -0.04, 0.85), (-0.04, 0.06, 1.55), (0.04, 0.02, 2.25), (0.0, 0.0, 2.75)]
    trunk_r = [(0.34, 0.32), (0.24, 0.23), (0.20, 0.19), (0.17, 0.16), (0.12, 0.12)]
    parts.append(build_sculpted_limb("cb_sk_trunk", trunk_pts, trunk_r, segments=22, mat=m["bark"]))
    for ri in range(5):
        ang = (ri / 5.0) * math.tau + 0.2
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(
            f"cb_sk_root_{ri}",
            [(ca * 0.22, sa * 0.22, 0.42), (ca * 0.58, sa * 0.58, 0.24), (ca * 0.96, sa * 0.96, 0.12)],
            [(0.12, 0.11), (0.08, 0.07), (0.03, 0.03)], segments=10, mat=m["bark"],
        ))

    blossom_mats = [m["pink_a"], m["pink_b"], m["pink_c"]]
    blossom_centers: list[tuple[float, float, float]] = []
    for bi in range(6):
        ang = (bi / 6.0) * math.tau + 0.18
        ca, sa = math.cos(ang), math.sin(ang)
        z_start = 1.95 + (bi % 3) * 0.28
        p1 = (ca * 0.12, sa * 0.12, z_start)
        p2 = (ca * 0.92, sa * 0.92, z_start + 0.65)
        p3 = (ca * 1.62, sa * 1.62, z_start + 0.98)
        parts.append(build_sculpted_limb(f"cb_sk_b1_{bi}", [p1, p2, p3], [(0.11, 0.10), (0.075, 0.07), (0.036, 0.036)], segments=12, mat=m["bark"]))
        blossom_centers.append(p3)
        # 3 forked sub-branches per primary limb
        for sub_i in (-1, 0, 1):
            sang = ang + sub_i * 0.42
            sc, ss = math.cos(sang), math.sin(sang)
            sp2 = (p2[0] + sc * 0.72, p2[1] + ss * 0.72, p2[2] + 0.52 + (0.26 if sub_i == 0 else 0.08))
            parts.append(build_sculpted_limb(f"cb_sk_b2_{bi}_{sub_i}", [p2, sp2], [(0.052, 0.048), (0.022, 0.022)], segments=8, mat=m["bark"]))
            blossom_centers.append(sp2)
    blossom_centers.extend([(0.0, 0.0, 3.85), (0.42, -0.35, 3.68), (-0.42, 0.38, 3.72)])

    # Lush sculpted 3-pink cherry blossom cloud clusters (overlapping organic blossom tufts)
    c_idx = 0
    for (cx, cy, cz) in blossom_centers:
        for k in range(5):
            ox = cx + rng.uniform(-0.46, 0.46)
            oy = cy + rng.uniform(-0.46, 0.46)
            oz = cz + rng.uniform(-0.24, 0.34)
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=rng.uniform(0.24, 0.42), location=(ox, oy, oz))
            cl = bpy.context.active_object
            cl.name = f"cb_sk_bl_{c_idx}"
            cl.scale = (rng.uniform(1.0, 1.38), rng.uniform(1.0, 1.38), rng.uniform(0.58, 0.84))
            bpy.ops.object.transform_apply(scale=True)
            _assign_mat(cl, blossom_mats[c_idx % 3])
            set_smooth(cl, 60.0)
            parts.append(cl)
            c_idx += 1

    # Fallen pink cherry petals scattered around the mossy base
    for pi in range(28):
        ang = (pi / 28.0) * math.tau + rng.uniform(-0.1, 0.1)
        rr = rng.uniform(0.55, 1.32)
        pet = make_beveled_box(f"cb_sk_pet_{pi}", (0.06, 0.04, 0.008), (0, 0, 0), bevel=0.003, mat=blossom_mats[pi % 3])
        parts.append(_place(pet, (math.cos(ang) * rr, math.sin(ang) * rr, 0.24 + (1.32 - rr) * 0.06), (0, 0, rng.uniform(0, math.tau))))
    return join_objects(parts, "cb_great_sakura")


def build_cb_crane_pair() -> bpy.types.Object:
    """Pair of graceful Japanese garden bronze & ivory red-crowned cranes on mossy granite slab."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("cb_cr_pl", width=0.98, depth=0.68, height=0.22, mat_body=m["stone"], mat_accent=m["moss"]))
    c1 = build_sculpted_bird("cb_cr_1", species="crane", height_m=1.32, mat=m["ivory"], accent_mat=m["vermilion"])
    c2 = build_sculpted_bird("cb_cr_2", species="crane", height_m=1.08, mat=m["bronze"], accent_mat=m["gold"])
    parts.append(_place(c1, (-0.24, 0.04, 0.215), (0, 0, -0.35)))
    parts.append(_place(c2, (0.26, -0.04, 0.215), (0.10, 0, 0.50)))
    return join_objects(parts, "cb_crane_pair")


def build_cb_stone_rabbits() -> bpy.types.Object:
    """Pair of hand-carved mossy-granite Japanese garden moon-rabbits (tsukimi usagi) nestled on a carved garden stone plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("cb_rb_pl", width=0.92, depth=0.68, height=0.52, mat_body=m["stone"], mat_accent=m["moss"]))
    for side, sc, rotz in ((-1.0, 1.0, -0.25), (1.0, 0.82, 0.35)):
        ox = side * 0.22
        r_parts: list[bpy.types.Object] = []
        # Plump crouched rabbit body + rounded haunches + head + cotton tail
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=18, radius=0.16 * sc, location=(0, 0.04 * sc, 0.14 * sc))
        bd = bpy.context.active_object
        bd.name = f"cb_rb_bd_{side}"
        bd.scale = (0.92, 1.24, 0.88)
        _assign_mat(bd, m["stone"])
        r_parts.append(bd)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=22, ring_count=16, radius=0.10 * sc, location=(0, -0.14 * sc, 0.24 * sc))
        hd = bpy.context.active_object
        hd.name = f"cb_rb_hd_{side}"
        hd.scale = (0.92, 1.12, 0.96)
        _assign_mat(hd, m["stone"])
        r_parts.append(hd)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.048 * sc, location=(0, 0.22 * sc, 0.11 * sc))
        tl = bpy.context.active_object
        tl.name = f"cb_rb_tl_{side}"
        _assign_mat(tl, m["ivory"])
        r_parts.append(tl)
        # Long sculpted upright rabbit ears fused directly into head before remesh & rotation!
        for es in (-1.0, 1.0):
            r_parts.append(build_sculpted_limb(
                f"cb_rb_ear_{side}_{es}",
                [(es * 0.036 * sc, -0.12 * sc, 0.26 * sc), (es * 0.055 * sc, -0.06 * sc, 0.44 * sc)],
                [(0.026 * sc, 0.016 * sc), (0.012 * sc, 0.008 * sc)], segments=10, mat=m["stone"],
            ))
        fused = join_objects(r_parts, f"cb_rb_f_{side}")
        apply_voxel_remesh(fused, voxel_size=0.008, smooth_iters=3)
        parts.append(_place(fused, (ox, 0, 0.515), (0, 0, rotz)))
    return join_objects(parts, "cb_stone_rabbits")


def build_cb_deer() -> bpy.types.Object:
    """Nara-inspired sculpted bronze garden sika deer (1.4 m) with branching antlers & stone garden plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("cb_dr_pl", width=0.66, depth=1.32, height=0.34, mat_body=m["stone"], mat_accent=m["moss"]))
    deer = build_anatomical_quadruped("cb_dr_body", species="deer", length_m=1.24, mat=m["bronze"], accent_mat=m["gold"], pose="standing")
    parts.append(_place(deer, (0, 0, 0.335)))
    return join_objects(parts, "cb_deer")


def build_cb_moon_stone() -> bpy.types.Object:
    """Carved granite tsukimi moon-viewing circular aperture stone stele (1.65 m) flanked by mossy rocks & bamboo stalks."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("cb_ms_pl", width=1.18, depth=0.68, height=0.26, mat_body=m["stone"], mat_accent=m["moss"]))
    # Sculpted circular carved granite moon-window ring standing upright on carved feet
    bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=16, major_radius=0.58, minor_radius=0.14, location=(0, 0, 0.96), rotation=(math.pi * 0.5, 0, 0))
    moon = bpy.context.active_object
    moon.name = "cb_ms_ring"
    moon.scale = (1.0, 0.65, 1.06)
    _assign_mat(moon, m["stone"])
    set_smooth(moon, 55.0)
    parts.append(moon)
    # Recessed brass full-moon crescent inlay & flanking mossy garden boulders + bamboo shoots
    for side in (-1.0, 1.0):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.24, location=(side * 0.54, 0.04, 0.40))
        rk = bpy.context.active_object
        rk.name = f"cb_ms_rk_{side}"
        rk.scale = (1.1, 0.9, 0.68)
        _assign_mat(rk, m["moss"] if side < 0 else m["stone"])
        set_smooth(rk, 55.0)
        parts.append(rk)
        for bi in range(3):
            parts.append(build_sculpted_limb(
                f"cb_ms_bm_{side}_{bi}",
                [(side * (0.48 + bi * 0.07), 0.14 - bi * 0.05, 0.26), (side * (0.52 + bi * 0.08), 0.16 - bi * 0.05, 1.48 - bi * 0.14)],
                [(0.018, 0.018), (0.014, 0.014)], segments=10, mat=m["bamboo"],
            ))
    return join_objects(parts, "cb_moon_stone")


def build_cb_kimono_stand() -> bpy.types.Object:
    """Black-and-gold lacquered Japanese iko kimono display rack (1.68 m) draped with a sculpted silk blossom-pink kimono & vermilion/gold obi sash."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Lacquered ebony iko stand: twin upright posts, curved feet, gold cap finials & upper bar
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"cb_km_ft_{side}", (0.07, 0.44, 0.06), (side * 0.62, 0, 0.03), bevel=0.012, mat=m["ebony"]))
        parts.append(revolve_profile(f"cb_km_p_{side}", [(0.026, 0.06), (0.024, 1.56), (0.032, 1.62)], segments=16, mat=m["ebony"]))
        _place(parts[-1], (side * 0.62, 0, 0))
        parts.append(_place(revolve_profile(f"cb_km_cap_{side}", [(0.034, 0), (0.038, 0.05), (0.02, 0.08)], segments=16, mat=m["gold"]), (side * 0.62, 0, 1.62)))
    for bz, blen in [(0.24, 1.24), (1.58, 1.54)]:
        parts.append(_place(revolve_profile(f"cb_km_bar_{bz:.2f}", [(0.022, -blen * 0.5), (0.022, blen * 0.5)], segments=16, mat=m["ebony"]), (0, 0, bz), (0, math.pi * 0.5, 0)))

    # Sculpted silk kimono draped over top bar: wide hanging furisode sleeves + pleated body + brocade gold obi band!
    body_rings = [
        (0.24, 0, 0, 0.36, 0.09),
        (0.66, 0, 0, 0.34, 0.08),
        (1.08, 0, 0, 0.34, 0.075),
        (1.52, 0, 0, 0.36, 0.07),
    ]
    parts.append(build_sculpted_draped_garment("cb_km_body", body_rings, folds=18, fold_depth=0.016, mat=m["pink_a"]))
    for side in (-1.0, 1.0):
        sl_rings = [
            (0.76, side * 0.52, 0, 0.19, 0.065),
            (1.16, side * 0.52, 0, 0.19, 0.060),
            (1.52, side * 0.50, 0, 0.20, 0.055),
        ]
        parts.append(build_sculpted_draped_garment(f"cb_km_sl_{side}", sl_rings, folds=12, fold_depth=0.012, mat=m["pink_b"]))
    # Vermilion & gold silk obi sash tied around waist
    parts.append(make_beveled_box("cb_km_obi", (0.72, 0.19, 0.22), (0, 0, 0.94), bevel=0.020, mat=m["vermilion"]))
    parts.append(make_beveled_box("cb_km_obijime", (0.74, 0.205, 0.036), (0, 0, 0.94), bevel=0.008, mat=m["gold"]))
    return join_objects(parts, "cb_kimono_stand")


def build_cb_koi() -> bpy.types.Object:
    """Sculpted garden pond display of two colorful koi carp (vermilion & ivory-gold) swimming around lotus lily pads over a carved stone water basin."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(revolve_profile("cb_ki_basin", [(0.62, 0.0), (0.68, 0.18), (0.72, 0.36), (0.64, 0.38), (0.58, 0.22)], segments=36, mat=m["stone"]))
    parts.append(revolve_profile("cb_ki_water", [(0.62, 0.32), (0.01, 0.33)], segments=32, mat=m["water"]))
    # Two gracefully curved koi carp swimming in yin-yang circle
    for ki, (ang0, kmat) in enumerate([(0.0, m["vermilion"]), (math.pi, m["ivory"])]):
        k_pts = []
        for s_i in range(6):
            a = ang0 + s_i * 0.34
            rr = 0.30
            k_pts.append((math.cos(a) * rr, math.sin(a) * rr, 0.36 + math.sin(s_i * 0.6) * 0.03))
        k_r = [(0.02, 0.025), (0.055, 0.065), (0.072, 0.082), (0.062, 0.072), (0.040, 0.050), (0.018, 0.035)]
        parts.append(build_sculpted_limb(f"cb_ki_fish_{ki}", k_pts, k_r, segments=18, mat=kmat))
    # 5 mossy lotus lily pads & pink lotus blossoms floating on water
    for li in range(5):
        ang = (li / 5.0) * math.tau + 0.4
        rr = 0.18 if li % 2 == 0 else 0.46
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.09, depth=0.014, location=(math.cos(ang) * rr, math.sin(ang) * rr, 0.34))
        pad = bpy.context.active_object
        pad.name = f"cb_ki_pad_{li}"
        _assign_mat(pad, m["moss"])
        parts.append(pad)
        if li < 3:
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.042, location=(math.cos(ang) * rr, math.sin(ang) * rr, 0.37))
            lot = bpy.context.active_object
            lot.name = f"cb_ki_lot_{li}"
            lot.scale = (1.0, 1.0, 0.65)
            _assign_mat(lot, m["pink_a"])
            parts.append(lot)
    return join_objects(parts, "cb_koi")


SPECS = [
    ("cb_great_sakura", build_cb_great_sakura_hero, "hero", 26800, ["Part 2 + B6.13 4.4 m gnarled sakura cherry tree with 3 branch tiers & 3-pink blossom clusters"]),
    ("cb_crane_pair", build_cb_crane_pair, "statue", 8800, ["Part 2 + B6.13 graceful bronze & ivory Japanese garden crane pair"]),
    ("cb_stone_rabbits", build_cb_stone_rabbits, "statue", 8800, ["Part 2 pair of carved mossy-granite Japanese garden moon-rabbits"]),
    ("cb_deer", build_cb_deer, "statue", 9000, ["Part 2 sculpted Nara-inspired bronze garden sika deer with branching antlers"]),
    ("cb_moon_stone", build_cb_moon_stone, "statue", 8600, ["Part 2 carved granite tsukimi moon-viewing circular stone stele with bamboo"]),
    ("cb_kimono_stand", build_cb_kimono_stand, "statue", 8800, ["Part 2 lacquered iko kimono display rack with sculpted silk blossom kimono & obi"]),
    ("cb_koi", build_cb_koi, "statue", 8800, ["Part 2 sculpted garden koi pair swimming among lotus lily pads in stone basin"]),
]


def _ensure_detail(obj: bpy.types.Object, min_tris: int, asset_class: str) -> None:
    if asset_class not in ("hero", "statue"):
        return
    for _pass in range(2):
        if count_tris(obj) >= min_tris:
            break
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        sub = obj.modifiers.new(f"SmoothDetail_{_pass}", "SUBSURF")
        sub.levels = 1
        sub.render_levels = 1
        bpy.ops.object.modifier_apply(modifier=sub.name)


def main() -> None:
    only_env = os.environ.get("OM_ONLY", "").strip()
    only_set = {s.strip() for s in only_env.split(",") if s.strip()} if only_env else None
    GLB_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_DIR.mkdir(parents=True, exist_ok=True)
    for asset_id, fn, asset_class, min_tris, notes in SPECS:
        if only_set and asset_id not in only_set:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        obj = fn()
        _ensure_detail(obj, min_tris, asset_class)
        tex_sz = 1024 if asset_class == "hero" else (512 if asset_class == "statue" else 256)
        meta = export_asset_pipeline(
            obj,
            asset_id=asset_id,
            theme_id=THEME_ID,
            asset_class=asset_class,
            glb_out_dir=GLB_DIR,
            proof_out_dir=PROOF_DIR,
            bake_maps=True,
            tex_size_override=tex_sz,
            samples=10,
            reference_notes=notes,
        )
        print(
            f"[CB-P2] {asset_id:22s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
