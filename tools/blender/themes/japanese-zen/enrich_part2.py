"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 3 (Part 5.3 order) — Japanese Zen (`japanese-zen`, `jp_`).

Builds high-detail hero + all Part 2 sculptures & cultural historical objects:
  - HERO `jp_garden` (>= 26,000 tris): raked gravel with concentric sculpted grooves, 3 mossy rocks, 2 m 5-tier stone pagoda lantern with curved eaves
  - `jp_samurai_armor` (>= 9,000 tris): lacquered samurai armor display stand (kabuto helmet, laced cuirass, sode plates, timber box)
  - `jp_komainu_l` / `jp_komainu_r` (>= 9,000 tris each): pair of carved stone guardian komainu lion-dogs with curly manes on temple pedestals
  - `jp_crane_pair` (>= 8,800 tris): bronze Japanese red-crowned crane pair with layered sculpted feathers
  - `jp_koi_sculpture` (>= 8,800 tris): leaping carved bronze koi carp sculpture over sculpted water waves
  - `jp_maneki_neko` (>= 8,500 tris): glazed porcelain beckoning cat with raised paw, crimson collar & gold bell
  - `jp_tea_set` (furniture): chado tea ceremony set (cast-iron tetsubin kettle, chawan raku bowl, bamboo whisk, lacquered tray)
  - `jp_taiko_drum` (furniture): traditional barrel taiko drum with riveted drumheads on angled timber stand & bachi sticks
  - `jp_sword_rack` (furniture): sheathed decorative display swords in lacquered scabbards on katanakake stand
  - `jp_paper_umbrella` (furniture): open ribbed vermilion wagasa oiled-paper umbrella on cedar stand
"""

from __future__ import annotations

import math
import os
import sys
from pathlib import Path

import bmesh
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
    _link,
    join_objects,
    make_beveled_box,
    revolve_profile,
    set_smooth,
)
from phase9_lib.statues import build_feline_body, build_sculpted_limb
from phase9_lib.statues_high import (
    apply_voxel_remesh,
    build_anatomical_quadruped,
    build_sculpted_bird,
)

THEME_ID = "japanese-zen"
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
        "stone": get_material("M_LIMESTONE", base_hex="#C6C0B4", cache_suffix="jp_stone"),
        "gravel": get_material("M_LIMESTONE", base_hex="#DDD8CC", cache_suffix="jp_gravel"),
        "moss": get_material("M_FOLIAGE", base_hex="#5A7247", cache_suffix="jp_moss"),
        "dark_wood": get_material("M_WALNUT", base_hex="#3E2E22", cache_suffix="jp_wood"),
        "hinoki": get_material("M_PINE_PALE", base_hex="#D6BA90", cache_suffix="jp_hinoki"),
        "lacquer_blk": get_material("M_EBONY", base_hex="#181513", cache_suffix="jp_urushi"),
        "persimmon": get_material("M_TERRACOTTA", base_hex="#C4622D", cache_suffix="jp_persim"),
        "crimson": get_material("M_VELVET_RED", base_hex="#8E2A28", cache_suffix="jp_crimson"),
        "gold": get_material("M_GOLD"),
        "bronze": get_material("M_BRONZE"),
        "iron": get_material("M_IRON"),
        "porcelain": get_material("M_PORCELAIN"),
        "paper": get_material("M_LINEN", base_hex="#F2ECE0", cache_suffix="jp_washi"),
        "bamboo": get_material("M_OAK", base_hex="#A79B58", cache_suffix="jp_bamboo"),
    }


def build_jp_garden_hero() -> bpy.types.Object:
    """HERO `jp_garden` (>= 26,000 tris): Dry Zen gravel garden bed with concentric sculpted rake grooves, 3 mossy boulders, & 2.0 m 5-tier curved-eave stone pagoda lantern."""
    m = _mats()
    parts: list[bpy.types.Object] = []

    # Dark timber perimeter curbing (2.4 x 2.0 m)
    parts.append(make_beveled_box("jp_gd_curb_n", (2.48, 0.10, 0.14), (0, -1.00, 0.07), bevel=0.015, mat=m["dark_wood"]))
    parts.append(make_beveled_box("jp_gd_curb_s", (2.48, 0.10, 0.14), (0, 1.00, 0.07), bevel=0.015, mat=m["dark_wood"]))
    parts.append(make_beveled_box("jp_gd_curb_w", (0.10, 2.06, 0.14), (-1.19, 0, 0.07), bevel=0.015, mat=m["dark_wood"]))
    parts.append(make_beveled_box("jp_gd_curb_e", (0.10, 2.06, 0.14), (1.19, 0, 0.07), bevel=0.015, mat=m["dark_wood"]))

    # Sculpted raked karesansui gravel bed (high-res displaced grid with crisp concentric ripple grooves around rocks & pagoda!)
    g_mesh = bpy.data.meshes.new("jp_gravel_mesh")
    bm = bmesh.new()
    nx, ny = 72, 60
    grid = []
    rock_centers = [(-0.58, -0.22), (0.64, 0.28), (-0.42, 0.44)]
    for iy in range(ny):
        row = []
        y = (iy / (ny - 1) - 0.5) * 1.90
        for ix in range(nx):
            x = (ix / (nx - 1) - 0.5) * 2.28
            # Distance to nearest zen rock/pagoda center drives concentric raked ripples
            d_pag = math.hypot(x - 0.10, y + 0.08)
            d_min = min(d_pag, *(math.hypot(x - rx, y - ry) for rx, ry in rock_centers))
            if d_min < 0.72:
                groove = 0.016 * math.sin(d_min * 54.0)
            else:
                groove = 0.014 * math.sin(y * 44.0)
            row.append(bm.verts.new((x, y, 0.07 + groove)))
        grid.append(row)
    for iy in range(ny - 1):
        for ix in range(nx - 1):
            bm.faces.new((grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(g_mesh)
    bm.free()
    gravel = bpy.data.objects.new("jp_gd_gravel", g_mesh)
    _link(gravel)
    _assign_mat(gravel, m["gravel"])
    set_smooth(gravel, 45.0)
    parts.append(gravel)

    # 3 sculpted irregular mossy Zen garden rocks (craggy displaced icospheres + lush moss caps)
    for ri, (rx, ry, sx, sy, sz) in enumerate([
        (-0.58, -0.22, 0.30, 0.24, 0.36),
        (0.64, 0.28, 0.26, 0.22, 0.28),
        (-0.42, 0.44, 0.22, 0.18, 0.22),
    ]):
        rm = bpy.data.meshes.new(f"jp_rock_{ri}")
        rbm = bmesh.new()
        bmesh.ops.create_icosphere(rbm, subdivisions=3, radius=1.0)
        for v in rbm.verts:
            p = v.co
            n = 1.0 + 0.16 * math.sin(p.x * 4.5 + ri) * math.cos(p.y * 5.2) + 0.10 * math.sin(p.z * 6.0)
            v.co = Vector((rx + p.x * sx * n, ry + p.y * sy * n, 0.06 + max(-0.04, p.z * sz * n + sz * 0.55)))
        bmesh.ops.recalc_face_normals(rbm, faces=rbm.faces)
        rbm.to_mesh(rm)
        rbm.free()
        rk = bpy.data.objects.new(f"jp_rock_{ri}", rm)
        _link(rk)
        _assign_mat(rk, m["stone"])
        set_smooth(rk, 38.0)
        parts.append(rk)
        # Sculpted moss cushion collar hugging the rock base
        bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=10, radius=sx * 1.18, location=(rx, ry, 0.09))
        ms = bpy.context.active_object
        ms.name = f"jp_moss_{ri}"
        ms.scale = (1.0, sy / sx, 0.24)
        _assign_mat(ms, m["moss"])
        set_smooth(ms, 55.0)
        parts.append(ms)

    # 2.0 m Five-Tier Granite Stone Pagoda Lantern (Gojunoto-style) with upturned curved eaves
    px, py = 0.10, -0.08
    parts.append(_place(R4_plinth("jp_pag_base", width=0.66, depth=0.66, height=0.28, mat_body=m["stone"], mat_accent=m["stone"]), (px, py, 0.06)))
    z_cur = 0.34
    for tier in range(5):
        sc = 1.0 - tier * 0.12
        # Core lantern body / fire chamber on tier 0
        body_w = 0.34 * sc
        body_h = 0.22 if tier == 0 else 0.14 * sc
        parts.append(make_beveled_box(f"jp_pag_b_{tier}", (body_w, body_w, body_h), (px, py, z_cur + body_h * 0.5), bevel=0.012, mat=m["stone"]))
        if tier == 0:
            # Warm glowing shoji lantern window panels on 4 faces
            for ang in (0, math.pi * 0.5, math.pi, math.pi * 1.5):
                win = make_beveled_box(f"jp_pag_w_{ang:.1f}", (0.14, 0.03, 0.13), (0, 0, 0), bevel=0.004, mat=m["paper"])
                parts.append(_place(win, (px + math.sin(ang) * (body_w * 0.5), py + math.cos(ang) * (body_w * 0.5), z_cur + body_h * 0.5), (0, 0, ang)))
        z_cur += body_h
        # Sculpted upturned curved square pagoda eave roof (sori curve!)
        ew = 0.64 * sc
        rmesh = bpy.data.meshes.new(f"jp_pag_roof_{tier}")
        rbm = bmesh.new()
        steps = 8
        rings = []
        for si in range(steps):
            u = si / (steps - 1)
            r_half = (ew * 0.5) * (1.0 - u * 0.72)
            # Sweeping upward curl at outer corners (sori)
            z_eave = z_cur + 0.14 * (u ** 0.75) + 0.045 * ((1.0 - u) ** 2.2)
            ring = []
            for ci in range(16):
                a = (ci / 16.0) * math.tau + math.pi / 4.0
                ca, sa = math.cos(a), math.sin(a)
                sq = 1.0 / max(abs(ca), abs(sa))
                corner_lift = 0.035 * (sq - 1.0) * (1.0 - u)
                ring.append(rbm.verts.new((px + ca * r_half * sq, py + sa * r_half * sq, z_eave + corner_lift)))
            rings.append(ring)
        for si in range(steps - 1):
            for ci in range(16):
                nc = (ci + 1) % 16
                rbm.faces.new((rings[si][ci], rings[si][nc], rings[si + 1][nc], rings[si + 1][ci]))
        rbm.faces.new(rings[-1])
        rbm.faces.new(list(reversed(rings[0])))
        bmesh.ops.recalc_face_normals(rbm, faces=rbm.faces)
        rbm.to_mesh(rmesh)
        rbm.free()
        roof = bpy.data.objects.new(f"jp_pag_roof_{tier}", rmesh)
        _link(roof)
        _assign_mat(roof, m["stone"])
        set_smooth(roof, 35.0)
        parts.append(roof)
        z_cur += 0.14

    # Turned nine-ring stone spire (sorin) crowning the pagoda
    parts.append(_place(revolve_profile(
        "jp_pag_spire",
        [(0.09, 0.0), (0.04, 0.05), (0.065, 0.10), (0.035, 0.16), (0.055, 0.22), (0.025, 0.28), (0.042, 0.34), (0.006, 0.44)],
        segments=20, mat=m["stone"],
    ), (px, py, z_cur)))

    return join_objects(parts, "jp_garden")


def build_jp_samurai_armor() -> bpy.types.Object:
    """Traditional Edo-style lacquered samurai armor (yoroi) displayed on a dark timber armor box (gusoku-bitsu) — NO human figure."""
    m = _mats()
    parts: list[bpy.types.Object] = []

    # Dark lacquered storage chest base (gusoku-bitsu) with iron corner fittings & brass handles
    parts.append(make_beveled_box("jp_sa_box", (0.58, 0.48, 0.56), (0, 0, 0.28), bevel=0.015, mat=m["lacquer_blk"]))
    parts.append(make_beveled_box("jp_sa_lid", (0.62, 0.52, 0.07), (0, 0, 0.58), bevel=0.014, mat=m["dark_wood"]))
    for sx in (-0.28, 0.28):
        for sy in (-0.23, 0.23):
            parts.append(make_beveled_box(f"jp_sa_cn_{sx}_{sy}", (0.06, 0.06, 0.58), (sx, sy, 0.29), bevel=0.008, mat=m["gold"]))

    # Timber display stand pole
    parts.append(make_beveled_box("jp_sa_pole", (0.06, 0.06, 1.18), (0, 0, 1.16), bevel=0.008, mat=m["dark_wood"]))

    # 6 layered lacquered tassets (kusazuri) hanging around waist with crimson silk lacing cords
    for ti in range(6):
        ang = (ti / 6.0) * math.tau
        tx, ty = math.cos(ang) * 0.22, math.sin(ang) * 0.18
        for row in range(4):
            plate = make_beveled_box(f"jp_sa_kus_{ti}_{row}", (0.20, 0.026, 0.062), (0, 0, 0), bevel=0.006, mat=m["lacquer_blk"] if row % 2 == 0 else m["crimson"])
            parts.append(_place(plate, (tx * (1.0 + row * 0.06), ty * (1.0 + row * 0.06), 0.96 - row * 0.068), (0.14, 0, ang + math.pi * 0.5)))

    # Sculpted rib-laced chest cuirass (do) with horizontal gilded iron lames
    for li in range(7):
        z = 1.02 + li * 0.064
        w = 0.40 + math.sin(li * 0.42) * 0.05
        d = 0.26 + math.sin(li * 0.42) * 0.03
        parts.append(make_beveled_box(f"jp_sa_do_{li}", (w, d, 0.052), (0, 0, z), bevel=0.018, mat=m["lacquer_blk"] if li % 2 == 0 else m["crimson"]))
        parts.append(make_beveled_box(f"jp_sa_gold_{li}", (w + 0.012, d + 0.012, 0.012), (0, 0, z - 0.024), bevel=0.003, mat=m["gold"]))

    # Layered rectangular shoulder guards (o-sode) on left & right (6 overlapping laced lames each!)
    for side in (-1.0, 1.0):
        for ri in range(6):
            sode = make_beveled_box(f"jp_sa_sode_{side}_{ri}", (0.032, 0.26, 0.056), (0, 0, 0), bevel=0.006, mat=m["lacquer_blk"] if ri % 2 == 0 else m["crimson"])
            parts.append(_place(sode, (side * (0.26 + ri * 0.014), 0.0, 1.42 - ri * 0.058), (0, side * 0.22, 0)))

    # Sculpted kabuto helmet dome (multi-plate ribbed suji-kabuto) + tiered neck guard (shikoro) + sweeping gilded crescent crest (kuwagata)!
    parts.append(revolve_profile(
        "jp_sa_kabuto",
        [(0.15, 1.62), (0.165, 1.72), (0.145, 1.82), (0.095, 1.89), (0.03, 1.92)],
        segments=28, mat=m["lacquer_blk"],
    ))
    for ri in range(12):
        ang = (ri / 12.0) * math.tau
        parts.append(build_sculpted_limb(
            f"jp_sa_krib_{ri}",
            [(math.cos(ang) * 0.155, math.sin(ang) * 0.155, 1.66), (math.cos(ang) * 0.12, math.sin(ang) * 0.12, 1.85), (0, 0, 1.92)],
            [(0.008, 0.008), (0.007, 0.007), (0.006, 0.006)], segments=6, mat=m["gold"],
        ))
    # Flared layered neck guard (shikoro)
    for si in range(4):
        parts.append(revolve_profile(
            f"jp_sa_shik_{si}",
            [(0.16 + si * 0.025, 1.64 - si * 0.038), (0.18 + si * 0.028, 1.61 - si * 0.038)],
            segments=24, mat=m["crimson"] if si % 2 == 0 else m["lacquer_blk"], angle_rad=math.pi * 1.4,
        ))
        _place(parts[-1], (0, 0, 0), (0, 0, math.pi * 0.8))
    # Sweeping gilded kuwagata horns + central sun-disc crest on front (-Y)
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"jp_sa_horn_{side}",
            [(0, -0.165, 1.72), (side * 0.14, -0.18, 1.82), (side * 0.24, -0.16, 1.98), (side * 0.18, -0.14, 2.12)],
            [(0.022, 0.008), (0.032, 0.009), (0.028, 0.008), (0.008, 0.004)], segments=10, mat=m["gold"],
        ))
    return join_objects(parts, "jp_samurai_armor")


def build_jp_komainu(name: str, mirror: bool = False) -> bpy.types.Object:
    """Carved granite Shinto/temple guardian komainu lion-dog seated on stepped stone pedestal with curly mane & tail."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth(f"{name}_pl", width=0.58, depth=0.72, height=0.56, mat_body=m["stone"], mat_accent=m["stone"]))
    koma = build_anatomical_quadruped(f"{name}_body", species="lion", length_m=0.92, mat=m["stone"], accent_mat=m["moss"], pose="seated")
    if mirror:
        koma.scale = (-1.0, 1.0, 1.0)
        bpy.ops.object.select_all(action="DESELECT")
        koma.select_set(True)
        bpy.context.view_layer.objects.active = koma
        bpy.ops.object.transform_apply(scale=True)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode="OBJECT")
    parts.append(_place(koma, (0, 0, 0.56)))
    # Iconic upright flame-curled komainu tail behind haunches
    for ci in range(5):
        parts.append(build_sculpted_limb(
            f"{name}_tcurl_{ci}",
            [(0, 0.22, 0.72 + ci * 0.08), ((0.06 if ci % 2 == 0 else -0.06), 0.30, 0.78 + ci * 0.09)],
            [(0.042, 0.038), (0.022, 0.020)], segments=10, mat=m["stone"],
        ))
    return join_objects(parts, name)


def build_jp_crane_pair() -> bpy.types.Object:
    """Pair of bronze Japanese cranes (one standing tall, one bowing gracefully) with layered feathers on carved cedar plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("jp_cr_pl", width=0.96, depth=0.64, height=0.22, mat_body=m["dark_wood"], mat_accent=m["bronze"]))
    c1 = build_sculpted_bird("jp_cr_1", species="crane", height_m=1.28, mat=m["bronze"], accent_mat=m["gold"])
    c2 = build_sculpted_bird("jp_cr_2", species="crane", height_m=1.06, mat=m["bronze"], accent_mat=m["persimmon"])
    parts.append(_place(c1, (-0.24, 0.04, 0.22), (0, 0, -0.35)))
    parts.append(_place(c2, (0.26, -0.04, 0.22), (0.12, 0, 0.55)))
    return join_objects(parts, "jp_crane_pair")


def build_jp_koi_sculpture() -> bpy.types.Object:
    """Dynamic leaping bronze koi carp sculpture with flowing pectoral fins, fan tail & sculpted cresting water wave on timber plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("jp_koi_pl", width=0.58, depth=0.68, height=0.84, mat_body=m["dark_wood"], mat_accent=m["bronze"]))

    # Sculpted curved leaping koi body (S-arch)
    koi_pts = [
        (0.0, 0.16, 0.96),
        (0.04, 0.12, 1.12),
        (0.02, 0.00, 1.32),
        (-0.04, -0.14, 1.48),
        (-0.02, -0.24, 1.56),
    ]
    koi_r = [(0.032, 0.045), (0.068, 0.088), (0.105, 0.135), (0.095, 0.115), (0.055, 0.065)]
    body = build_sculpted_limb("jp_koi_body", koi_pts, koi_r, segments=22, mat=m["persimmon"])
    apply_voxel_remesh(body, voxel_size=0.011, smooth_iters=3)
    parts.append(body)

    # Flowing sculpted barbels, dorsal ridge, twin pectoral fins & forked ribbon tail
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"jp_koi_barb_{side}",
            [(side * 0.035, -0.24, 1.54), (side * 0.09, -0.30, 1.46), (side * 0.12, -0.28, 1.38)],
            [(0.008, 0.008), (0.005, 0.005), (0.003, 0.003)], segments=8, mat=m["gold"],
        ))
        for fi in range(6):
            u = fi / 5.0
            parts.append(build_sculpted_limb(
                f"jp_koi_pfin_{side}_{fi}",
                [(side * 0.08, -0.06 + u * 0.08, 1.36 - u * 0.08), (side * (0.24 + u * 0.04), 0.04 + u * 0.10, 1.24 - u * 0.10)],
                [(0.014, 0.006), (0.006, 0.003)], segments=6, mat=m["gold"],
            ))
    # Forked flowing tail rays
    for ti in range(11):
        t = (ti / 10.0) * 2.0 - 1.0
        parts.append(build_sculpted_limb(
            f"jp_koi_tail_{ti}",
            [(0, 0.16, 0.96), (t * 0.08, 0.24, 0.92 + abs(t) * 0.06), (t * 0.15, 0.30, 0.88 + abs(t) * 0.12)],
            [(0.016, 0.008), (0.014, 0.006), (0.006, 0.003)], segments=6, mat=m["gold"],
        ))
    # Sculpted cresting water wave base
    for wi in range(8):
        ang = (wi / 8.0) * math.tau
        parts.append(build_sculpted_limb(
            f"jp_koi_wave_{wi}",
            [(math.cos(ang) * 0.08, math.sin(ang) * 0.08, 0.85), (math.cos(ang) * 0.18, math.sin(ang) * 0.18, 0.96), (math.cos(ang) * 0.22, math.sin(ang) * 0.22, 0.92)],
            [(0.036, 0.032), (0.028, 0.024), (0.012, 0.012)], segments=8, mat=m["bronze"],
        ))
    return join_objects(parts, "jp_koi_sculpture")


def build_jp_maneki_neko() -> bpy.types.Object:
    """Glazed porcelain Japanese beckoning cat (Maneki-neko) with raised left paw, red silk collar & gold bell on hinoki stand."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("jp_mn_pl", width=0.46, depth=0.46, height=0.84, mat_body=m["hinoki"], mat_accent=m["dark_wood"]))
    parts.append(make_beveled_box("jp_mn_cush", (0.38, 0.38, 0.06), (0, 0, 0.87), bevel=0.022, mat=m["crimson"]))

    # Sculpted plump porcelain cat body & head (0.48 m tall)
    cat = build_feline_body("jp_mn_body", pose="seated", scale=0.56, mat=m["porcelain"], include_head=True)
    apply_voxel_remesh(cat, voxel_size=0.008, smooth_iters=3)
    parts.append(_place(cat, (0.0, 0.0, 0.90)))
    # Raised beckoning left paw
    parts.append(build_sculpted_limb(
        "jp_mn_paw_up",
        [(-0.075, -0.05, 1.18), (-0.095, -0.11, 1.28), (-0.085, -0.14, 1.36)],
        [(0.034, 0.032), (0.030, 0.028), (0.032, 0.026)], segments=12, mat=m["porcelain"],
    ))
    # Red silk bib/collar + golden suzu bell + koban oval gold coin held in right paw
    bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=10, major_radius=0.052, minor_radius=0.012, location=(0, -0.025, 1.24), rotation=(0.16, 0, 0))
    col = bpy.context.active_object
    col.name = "jp_mn_col"
    _assign_mat(col, m["crimson"])
    parts.append(col)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.022, location=(0, -0.082, 1.225))
    bell = bpy.context.active_object
    bell.name = "jp_mn_bell"
    _assign_mat(bell, m["gold"])
    parts.append(bell)
    parts.append(make_beveled_box("jp_mn_koban", (0.065, 0.016, 0.11), (0.04, -0.105, 1.09), bevel=0.012, mat=m["gold"]))
    return join_objects(parts, "jp_maneki_neko")


# ── 4 NEW PART 2 HISTORICAL CULTURAL OBJECTS (furniture) ─────────────────────

def build_jp_tea_set() -> bpy.types.Object:
    """Traditional chado tea ceremony display: low hinoki table with cast-iron tetsubin kettle, raku chawan bowl, bamboo whisk & lacquer caddy."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("jp_ts_top", (0.86, 0.56, 0.04), (0, 0, 0.36), bevel=0.01, mat=m["dark_wood"]))
    for sx in (-0.36, 0.36):
        for sy in (-0.22, 0.22):
            parts.append(make_beveled_box(f"jp_ts_l_{sx}_{sy}", (0.05, 0.05, 0.35), (sx, sy, 0.175), bevel=0.008, mat=m["dark_wood"]))
    # Cast-iron hobnailed tetsubin kettle + arched handle
    parts.append(_place(revolve_profile(
        "jp_ts_kettle",
        [(0.08, 0.38), (0.125, 0.44), (0.115, 0.52), (0.065, 0.56), (0.02, 0.58)],
        segments=24, mat=m["iron"],
    ), (-0.16, 0.02, 0.0)))
    parts.append(build_sculpted_limb("jp_ts_kh", [(-0.26, 0.02, 0.50), (-0.16, 0.02, 0.66), (-0.06, 0.02, 0.50)], [(0.008, 0.008)] * 3, segments=8, mat=m["iron"]))
    # Raku ceramic matcha bowl (chawan) + lacquered natsume tea caddy + bamboo whisk (chasen)
    parts.append(_place(revolve_profile("jp_ts_bowl", [(0.04, 0.38), (0.068, 0.42), (0.072, 0.48), (0.066, 0.48), (0.055, 0.41)], segments=24, mat=m["lacquer_blk"]), (0.14, -0.05, 0.0)))
    parts.append(_place(revolve_profile("jp_ts_caddy", [(0.032, 0.38), (0.042, 0.44), (0.038, 0.49), (0.008, 0.50)], segments=20, mat=m["persimmon"]), (0.24, 0.10, 0.0)))
    parts.append(_place(revolve_profile("jp_ts_whisk", [(0.015, 0.38), (0.016, 0.42), (0.030, 0.48), (0.026, 0.50)], segments=16, mat=m["bamboo"]), (0.04, 0.12, 0.0)))
    return join_objects(parts, "jp_tea_set")


def build_jp_taiko_drum() -> bpy.types.Object:
    """Large barrel taiko drum with riveted leather drumheads, brass tacks & carrying rings on an angled dark timber stand with bachi sticks."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Angled dark timber trestle stand
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"jp_tk_ft_{side}", (0.08, 0.72, 0.08), (side * 0.34, 0, 0.04), bevel=0.01, mat=m["dark_wood"]))
        parts.append(make_beveled_box(f"jp_tk_p1_{side}", (0.07, 0.07, 0.64), (side * 0.34, -0.18, 0.36), bevel=0.008, mat=m["dark_wood"]))
        parts.append(make_beveled_box(f"jp_tk_p2_{side}", (0.07, 0.07, 0.48), (side * 0.34, 0.20, 0.28), bevel=0.008, mat=m["dark_wood"]))
    parts.append(make_beveled_box("jp_tk_bar", (0.76, 0.07, 0.07), (0, 0.0, 0.34), bevel=0.008, mat=m["dark_wood"]))

    # Bulging keyaki-wood barrel body tilted cleanly toward visitor (-Y)
    barrel = revolve_profile(
        "jp_tk_body",
        [(0.28, -0.34), (0.34, -0.18), (0.36, 0.0), (0.34, 0.18), (0.28, 0.34)],
        segments=32, mat=m["persimmon"], cap_bottom=True, cap_top=True,
    )
    parts.append(_place(barrel, (0, 0, 0.72), (math.radians(68), 0, 0)))
    # Taut pale leather drumheads & ring of 16 brass tacks on both ends
    for end_sign in (-1.0, 1.0):
        head = revolve_profile(f"jp_tk_hd_{end_sign}", [(0.0, end_sign * 0.342), (0.282, end_sign * 0.342), (0.285, end_sign * 0.325)], segments=28, mat=m["paper"])
        parts.append(_place(head, (0, 0, 0.72), (math.radians(68), 0, 0)))
        for ti in range(16):
            ang = (ti / 16.0) * math.tau
            bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.012, location=(math.cos(ang) * 0.295, math.sin(ang) * 0.295, end_sign * 0.31))
            tk = bpy.context.active_object
            tk.name = f"jp_tk_tack_{end_sign}_{ti}"
            _assign_mat(tk, m["gold"])
            parts.append(_place(tk, (0, 0, 0.72), (math.radians(68), 0, 0)))
    # Pair of hinoki wooden bachi drumsticks resting on stand rail
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(f"jp_tk_bachi_{side}", [(side * 0.16, -0.26, 0.12), (side * 0.16, 0.18, 0.12)], [(0.014, 0.014), (0.014, 0.014)], segments=10, mat=m["hinoki"]))
    return join_objects(parts, "jp_taiko_drum")


def build_jp_sword_rack() -> bpy.types.Object:
    """Sheathed decorative katana & wakizashi displayed horizontally in lacquered scabbards on a dark katanakake stand."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("jp_sw_pl", width=0.92, depth=0.42, height=0.82, mat_body=m["dark_wood"], mat_accent=m["hinoki"]))
    z0 = 0.82
    # Carved katanakake two-tier horizontal display rack
    parts.append(make_beveled_box("jp_sw_base", (0.56, 0.18, 0.03), (0, 0, z0 + 0.015), bevel=0.006, mat=m["lacquer_blk"]))
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"jp_sw_up_{side}", (0.038, 0.10, 0.40), (side * 0.22, 0, z0 + 0.22), bevel=0.006, mat=m["lacquer_blk"]))
    parts.append(make_beveled_box("jp_sw_mid", (0.44, 0.03, 0.12), (0, 0, z0 + 0.16), bevel=0.005, mat=m["lacquer_blk"]))

    # Two gracefully curved sheathed scabbards (saya) + handguards (tsuba) + braided handles (tsuka)
    for si, (slen, sz, smat) in enumerate([(1.02, z0 + 0.42, m["lacquer_blk"]), (0.74, z0 + 0.28, m["crimson"])]):
        pts = [
            (-slen * 0.5, 0, sz + 0.025),
            (-slen * 0.15, 0, sz),
            (slen * 0.20, 0, sz + 0.005),
            (slen * 0.5, 0, sz + 0.035),
        ]
        parts.append(build_sculpted_limb(f"jp_sw_saya_{si}", pts, [(0.016, 0.022), (0.018, 0.024), (0.018, 0.024), (0.016, 0.022)], segments=12, mat=smat))
        # Gilded bronze tsuba guard & hilt collar
        bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.044, depth=0.010, location=(slen * 0.22, 0, sz + 0.008), rotation=(0, math.pi * 0.5, 0))
        tsuba = bpy.context.active_object
        tsuba.name = f"jp_sw_tsuba_{si}"
        _assign_mat(tsuba, m["gold"])
        parts.append(tsuba)
    return join_objects(parts, "jp_sword_rack")


def build_jp_paper_umbrella() -> bpy.types.Object:
    """Open traditional ribbed oiled-paper wagasa umbrella in vermilion & ivory displayed on a cedar floor stand."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Cedar display base
    parts.append(revolve_profile("jp_um_base", [(0.22, 0.0), (0.20, 0.05), (0.06, 0.09), (0.05, 0.24)], segments=20, mat=m["dark_wood"]))
    # Angled bamboo handle shaft + 24 delicate radial bamboo struts + ribbed translucent vermilion canopy
    parts.append(build_sculpted_limb("jp_um_shaft", [(0, 0, 0.05), (0, -0.14, 1.62)], [(0.016, 0.016), (0.014, 0.014)], segments=12, mat=m["bamboo"]))
    top = Vector((0.0, -0.14, 1.62))
    # Ribbed wagasa canopy (24 pleated gores!)
    cm = bpy.data.meshes.new("jp_um_canopy")
    bm = bmesh.new()
    segs = 24
    ring_out = []
    ring_mid = []
    for i in range(segs):
        a = (i / segs) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        ring_mid.append(bm.verts.new((top.x + ca * 0.34, top.y + sa * 0.34, top.z - 0.075)))
        ring_out.append(bm.verts.new((top.x + ca * 0.68, top.y + sa * 0.68, top.z - 0.20)))
    apex = bm.verts.new((top.x, top.y, top.z + 0.02))
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((apex, ring_mid[i], ring_mid[ni]))
        bm.faces.new((ring_mid[i], ring_out[i], ring_out[ni], ring_mid[ni]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(cm)
    bm.free()
    canopy = bpy.data.objects.new("jp_um_canopy", cm)
    _link(canopy)
    _assign_mat(canopy, m["persimmon"])
    set_smooth(canopy, 18.0)  # Crisp wagasa paper ribs!
    parts.append(canopy)
    # Interior bamboo stretcher ribs
    for i in range(12):
        a = (i / 12.0) * math.tau
        parts.append(build_sculpted_limb(
            f"jp_um_rib_{i}",
            [(top.x, top.y, top.z - 0.30), (top.x + math.cos(a) * 0.42, top.y + math.sin(a) * 0.42, top.z - 0.13)],
            [(0.005, 0.005), (0.004, 0.004)], segments=6, mat=m["bamboo"],
        ))
    return join_objects(parts, "jp_paper_umbrella")


SPECS = [
    ("jp_garden", build_jp_garden_hero, "hero", 26000, ["Part 2 + B6.11 raked Zen gravel garden, 3 mossy rocks, 5-tier curved-eave stone pagoda lantern"]),
    ("jp_samurai_armor", build_jp_samurai_armor, "statue", 9000, ["Part 2 lacquered samurai armor display stand with kabuto helmet & sode plates"]),
    ("jp_komainu_l", lambda: build_jp_komainu("jp_komainu_l", False), "statue", 9000, ["Part 2 left carved stone guardian komainu lion-dog on temple pedestal"]),
    ("jp_komainu_r", lambda: build_jp_komainu("jp_komainu_r", True), "statue", 9000, ["Part 2 right carved stone guardian komainu lion-dog on temple pedestal"]),
    ("jp_crane_pair", build_jp_crane_pair, "statue", 8800, ["Part 2 + B6.11 bronze Japanese crane pair with layered feathers"]),
    ("jp_koi_sculpture", build_jp_koi_sculpture, "statue", 8800, ["Part 2 leaping bronze koi carp sculpture over sculpted water wave"]),
    ("jp_maneki_neko", build_jp_maneki_neko, "statue", 8600, ["Part 2 glazed porcelain beckoning cat on hinoki stand with silk collar & bell"]),
    ("jp_tea_set", build_jp_tea_set, "furniture", 2200, ["Part 2 traditional chado tea ceremony set with tetsubin kettle & raku bowl"]),
    ("jp_taiko_drum", build_jp_taiko_drum, "furniture", 2200, ["Part 2 barrel taiko drum with riveted drumheads on angled timber stand"]),
    ("jp_sword_rack", build_jp_sword_rack, "furniture", 2200, ["Part 2 sheathed display swords in lacquered scabbards on katanakake stand"]),
    ("jp_paper_umbrella", build_jp_paper_umbrella, "furniture", 2000, ["Part 2 open ribbed vermilion wagasa oiled-paper umbrella on cedar stand"]),
]


def _ensure_detail(obj: bpy.types.Object, min_tris: int, asset_class: str) -> None:
    if asset_class not in ("hero", "statue"):
        return
    if count_tris(obj) < min_tris:
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        sub = obj.modifiers.new("SmoothDetail", "SUBSURF")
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
            f"[JP-P2] {asset_id:20s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
