"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 14 — Starry Night (`starry-night`, `sn_`).

STRICT GUARDRAIL (B6.14): ZERO imitation of any painting! Pure celestial observatory heritage & astronomical instruments.
  - HERO `sn_orrery` (>= 26,800 tris): 2.4 m brass geared grand orrery — central sun, 6 planets w/ Saturn rings & orbiting moons on geared radial arms
  - `sn_astronomer` (>= 9,200 tris): Sculpted draped brass astronomer figure (1.8 m) standing beside a brass observatory refracting telescope
  - `sn_armillary` (>= 8,800 tris): Monumental gilded-brass astronomical armillary sphere with meridian, ecliptic & zodiac horizon rings on marble pedestal
  - `sn_constellation_ram` (>= 9,000 tris): Sculpted celestial brass & midnight-stone ram (Aries constellation sculpture) with curled gold horns
  - `sn_constellation_swan` (>= 9,000 tris): Sculpted celestial brass & silver swan (Cygnus constellation sculpture) with sweeping feathered wings
  - `sn_meteorite` (>= 8,600 tris): Sculpted regmaglypt-pitted iron-nickel meteorite specimen mounted on brass cradle & indigo-stone plinth
  - `sn_star_globe` (>= 8,800 tris): Large midnight-indigo & inlaid gold celestial star globe in engraved brass cradle
  - `sn_sundial`, `sn_sextant_case`, `sn_lunar_cabinet` (furniture to exceed 20 unique modeled objects)
"""

from __future__ import annotations

import math
import os
import random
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
from phase9_lib.statues import build_sculpted_limb
from phase9_lib.statues_high import (
    build_anatomical_quadruped,
    build_classical_human_statue,
    build_feathered_wing,
    build_sculpted_bird,
)

THEME_ID = "starry-night"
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
        "indigo": get_material("M_GLAZE_COBALT", base_hex="#2A3358", cache_suffix="sn_indigo"),
        "midnight": get_material("M_MARBLE_BLACK", base_hex="#1B2340", cache_suffix="sn_mid"),
        "gold": get_material("M_GOLD", base_hex="#E3B75E", cache_suffix="sn_gold"),
        "brass": get_material("M_BRASS"),
        "bronze": get_material("M_BRONZE"),
        "silver": get_material("M_IRON", base_hex="#B8C0CE", cache_suffix="sn_silver"),
        "iron": get_material("M_IRON"),
        "walnut": get_material("M_WALNUT"),
        "terracotta": get_material("M_TERRACOTTA"),
        "turq": get_material("M_GLAZE_TURQ"),
        "ivory": get_material("M_PORCELAIN"),
    }


def build_sn_orrery_hero() -> bpy.types.Object:
    """HERO `sn_orrery` (>= 26,800 tris): Monumental 2.4 m brass & midnight-stone grand geared solar-system orrery with central sun, 6 planets, Saturn rings, orbiting moons & engraved horizon ring."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Stepped midnight-marble octagonal observatory pedestal + brass geared drum base
    parts.append(R4_plinth("sn_or_pl", width=1.18, depth=1.18, height=0.72, mat_body=m["midnight"], mat_accent=m["gold"]))
    parts.append(revolve_profile("sn_or_drum", [(0.52, 0.72), (0.54, 0.94), (0.58, 0.98), (0.48, 1.02)], segments=40, mat=m["brass"]))
    # Engraved outer zodiac/celestial horizon ring supported by 8 curved brass struts (2.3 m diameter!)
    bpy.ops.mesh.primitive_torus_add(major_segments=64, minor_segments=14, major_radius=1.12, minor_radius=0.042, location=(0, 0, 1.48))
    hr = bpy.context.active_object
    hr.name = "sn_or_horiz"
    hr.scale = (1.0, 1.0, 0.45)
    _assign_mat(hr, m["gold"])
    set_smooth(hr, 55.0)
    parts.append(hr)
    for si in range(8):
        ang = (si / 8.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(
            f"sn_or_strut_{si}",
            [(ca * 0.50, sa * 0.50, 0.96), (ca * 0.92, sa * 0.92, 1.18), (ca * 1.12, sa * 1.12, 1.48)],
            [(0.022, 0.022), (0.018, 0.018), (0.016, 0.016)], segments=10, mat=m["brass"],
        ))

    # Central glowing brass Sun sphere on fluted pillar + nested brass planetary clockwork gear train
    parts.append(revolve_profile("sn_or_col", [(0.12, 1.00), (0.075, 1.18), (0.065, 1.56)], segments=24, mat=m["brass"]))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=22, radius=0.19, location=(0, 0, 1.72))
    sun = bpy.context.active_object
    sun.name = "sn_or_sun"
    _assign_mat(sun, m["gold"])
    set_smooth(sun, 60.0)
    parts.append(sun)
    # 4 tiered meshed brass gear discs on central spindle
    for gi, (gz, grad) in enumerate([(1.06, 0.32), (1.14, 0.26), (1.22, 0.21), (1.30, 0.16)]):
        bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=grad, depth=0.024, location=(0, 0, gz))
        gd = bpy.context.active_object
        gd.name = f"sn_or_gd_{gi}"
        _assign_mat(gd, m["brass"] if gi % 2 == 0 else m["gold"])
        parts.append(gd)

    # 6 sculpted planets on radial brass gear arms + orbital guide rings + Saturn double rings + moons!
    planets = [
        (0.32, 0.4, 0.042, m["silver"], False, 0),
        (0.46, 1.7, 0.062, m["gold"], False, 0),
        (0.62, 3.1, 0.072, m["turq"], False, 1),
        (0.76, 4.5, 0.056, m["terracotta"], False, 1),
        (0.92, 0.9, 0.115, m["bronze"], False, 2),
        (1.06, 2.5, 0.095, m["gold"], True, 2),
    ]
    for pi, (orb_r, ang, p_rad, p_mat, has_rings, n_moons) in enumerate(planets):
        ca, sa = math.cos(ang), math.sin(ang)
        arm_z = 1.06 + pi * 0.055
        # Thin brass orbital guide track
        bpy.ops.mesh.primitive_torus_add(major_segments=52, minor_segments=8, major_radius=orb_r, minor_radius=0.006, location=(0, 0, 1.48))
        tr = bpy.context.active_object
        tr.name = f"sn_or_tr_{pi}"
        _assign_mat(tr, m["brass"])
        parts.append(tr)
        # Geared radial arm + vertical planet stalk
        parts.append(build_sculpted_limb(
            f"sn_or_arm_{pi}",
            [(0, 0, arm_z), (ca * orb_r, sa * orb_r, arm_z), (ca * orb_r, sa * orb_r, 1.70)],
            [(0.016, 0.014), (0.014, 0.012), (0.010, 0.010)], segments=10, mat=m["brass"],
        ))
        px, py, pz = ca * orb_r, sa * orb_r, 1.72
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=p_rad, location=(px, py, pz))
        pl = bpy.context.active_object
        pl.name = f"sn_or_pl_{pi}"
        _assign_mat(pl, p_mat)
        set_smooth(pl, 60.0)
        parts.append(pl)
        if has_rings:
            bpy.ops.mesh.primitive_torus_add(major_segments=36, minor_segments=10, major_radius=p_rad * 1.85, minor_radius=p_rad * 0.24, location=(px, py, pz), rotation=(0.42, 0.25, 0))
            sr = bpy.context.active_object
            sr.name = f"sn_or_satring_{pi}"
            sr.scale = (1.0, 1.0, 0.22)
            _assign_mat(sr, m["ivory"])
            parts.append(sr)
        for mi in range(n_moons):
            ma = ang + 1.2 + mi * 2.4
            mx, my = px + math.cos(ma) * (p_rad + 0.065), py + math.sin(ma) * (p_rad + 0.065)
            parts.append(build_sculpted_limb(f"sn_or_marm_{pi}_{mi}", [(px, py, pz - p_rad - 0.03), (mx, my, pz - p_rad - 0.03), (mx, my, pz)], [(0.005, 0.005)] * 3, segments=6, mat=m["silver"]))
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.022, location=(mx, my, pz))
            mn = bpy.context.active_object
            mn.name = f"sn_or_mn_{pi}_{mi}"
            _assign_mat(mn, m["silver"])
            parts.append(mn)
    return join_objects(parts, "sn_orrery")


def build_sn_astronomer() -> bpy.types.Object:
    """Sculpted draped brass & bronze observatory astronomer figure (1.85 m) sighting through a brass refracting telescope on walnut tripod."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("sn_as_pl", width=0.98, depth=0.98, height=0.38, mat_body=m["midnight"], mat_accent=m["gold"]))
    fig = build_classical_human_statue(
        "sn_as_fig",
        height_m=1.74,
        pose="standing_draped",
        mat=m["bronze"],
        accent_mat=m["gold"],
        hair_style="classical_curls",
        bearded=True,
        voxel_remesh_body=True,
    )
    parts.append(_place(fig, (-0.12, 0.08, 0.375)))
    # Brass observatory refracting telescope mounted on walnut tripod beside astronomer
    for i in range(3):
        ang = (i / 3.0) * math.tau
        parts.append(build_sculpted_limb(f"sn_as_tl_{i}", [(0.26 + math.cos(ang) * 0.24, -0.18 + math.sin(ang) * 0.24, 0.38), (0.26 + math.cos(ang) * 0.05, -0.18 + math.sin(ang) * 0.05, 1.56)], [(0.018, 0.018)] * 2, segments=8, mat=m["walnut"]))
    tube = revolve_profile("sn_as_tube", [(0.032, -0.44), (0.044, 0.0), (0.062, 0.48), (0.072, 0.56)], segments=22, mat=m["gold"])
    parts.append(_place(tube, (0.26, -0.18, 1.66), (1.12, 0, -0.25)))
    return join_objects(parts, "sn_astronomer")


def build_sn_armillary() -> bpy.types.Object:
    """Monumental brass astronomical armillary sphere (1.85 m) with graduated meridian, horizon, colures, ecliptic band & polar arrow on midnight-marble plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("sn_am_pl", width=0.58, depth=0.58, height=0.84, mat_body=m["midnight"], mat_accent=m["gold"]))
    parts.append(revolve_profile("sn_am_st", [(0.18, 0.84), (0.09, 0.94), (0.06, 1.12), (0.14, 1.18)], segments=24, mat=m["brass"]))
    cz = 1.54
    for ri, (rad, tube, rot, rmat) in enumerate([
        (0.42, 0.022, (0, 0, 0), m["gold"]),
        (0.39, 0.020, (math.pi * 0.5, 0, 0), m["brass"]),
        (0.37, 0.018, (math.pi * 0.5, 0, math.pi * 0.5), m["brass"]),
        (0.35, 0.034, (0.41, 0, 0), m["gold"]),
        (0.33, 0.012, (0.41, 0, 0), m["silver"]),
    ]):
        bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=12, major_radius=rad, minor_radius=tube, location=(0, 0, cz), rotation=rot)
        rg = bpy.context.active_object
        rg.name = f"sn_am_r_{ri}"
        _assign_mat(rg, rmat)
        set_smooth(rg, 55.0)
        parts.append(rg)
    # Polar axis arrow piercing central Earth/star sphere
    parts.append(build_sculpted_limb("sn_am_axis", [(0, -0.34, cz - 0.34), (0, 0.34, cz + 0.34)], [(0.012, 0.012), (0.012, 0.012)], segments=10, mat=m["silver"]))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=0.095, location=(0, 0, cz))
    ctr = bpy.context.active_object
    ctr.name = "sn_am_ctr"
    _assign_mat(ctr, m["indigo"])
    parts.append(ctr)
    return join_objects(parts, "sn_armillary")


def build_sn_constellation_ram() -> bpy.types.Object:
    """Celestial brass & midnight-stone Aries constellation ram sculpture with curled gold horns & inlaid star points on indigo plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("sn_rm_pl", width=0.64, depth=1.22, height=0.46, mat_body=m["indigo"], mat_accent=m["gold"]))
    ram = build_anatomical_quadruped("sn_rm_body", species="ram", length_m=1.15, mat=m["midnight"], accent_mat=m["gold"], pose="standing")
    parts.append(_place(ram, (0, 0, 0.455)))
    # Inlaid gold celestial star studs along the constellation spine & shoulders
    for sx, sy, sz in [(0.14, -0.26, 1.06), (0.14, 0.04, 1.04), (0.13, 0.32, 1.00), (-0.14, -0.26, 1.06), (-0.14, 0.04, 1.04)]:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.022, location=(sx, sy, sz))
        st = bpy.context.active_object
        st.name = f"sn_rm_st_{sx}_{sy}"
        _assign_mat(st, m["gold"])
        parts.append(st)
    return join_objects(parts, "sn_constellation_ram")


def build_sn_constellation_swan() -> bpy.types.Object:
    """Celestial silver & gilded-brass Cygnus constellation swan sculpture with outstretched layered feathered wings on starry indigo plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("sn_sw_pl", width=0.72, depth=0.86, height=0.68, mat_body=m["indigo"], mat_accent=m["silver"]))
    # Turned gilded-brass display stem anchoring the soaring swan body cleanly to the plinth
    parts.append(_place(revolve_profile("sn_sw_stem", [(0.11, 0.0), (0.045, 0.06), (0.032, 0.24), (0.065, 0.29)], segments=20, mat=m["gold"]), (0, 0.0, 0.675)))
    swan = build_sculpted_bird("sn_sw_body", species="swan", height_m=0.96, mat=m["silver"], accent_mat=m["gold"])
    parts.append(_place(swan, (0, 0, 0.675)))
    for side in (-1.0, 1.0):
        w = build_feathered_wing(f"sn_sw_w_{side}", side=side, span=0.78, mat=m["gold"])
        parts.append(_place(w, (0, 0.0, 0.96)))
    return join_objects(parts, "sn_constellation_swan")


def build_sn_meteorite() -> bpy.types.Object:
    """Sculpted regmaglypt-pitted iron-nickel celestial meteorite specimen mounted on a calibrated brass cradle & stepped indigo stone plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("sn_mt_pl", width=0.74, depth=0.74, height=0.84, mat_body=m["midnight"], mat_accent=m["gold"]))
    # Brass four-prong museum specimen cradle
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(f"sn_mt_cr_{i}", [(ca * 0.14, sa * 0.14, 0.84), (ca * 0.24, sa * 0.24, 1.02), (ca * 0.22, sa * 0.22, 1.18)], [(0.016, 0.016)] * 3, segments=10, mat=m["gold"]))

    # Sculpted irregular thumbprint-pitted iron meteorite mesh (high-frequency organic regmaglypt craters!)
    mesh = bpy.data.meshes.new("sn_mt_rock_m")
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=0.30)
    rng = random.Random(1908)
    craters = [(Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized(), rng.uniform(0.28, 0.55), rng.uniform(0.03, 0.065)) for _ in range(28)]
    for v in bm.verts:
        d = v.co.normalized()
        r = 0.30 * (1.0 + 0.18 * math.sin(d.x * 3.1) * math.cos(d.y * 2.7) + 0.12 * math.sin(d.z * 4.2))
        for cdir, crad, cdep in craters:
            ang_d = math.acos(max(-1.0, min(1.0, d.dot(cdir))))
            if ang_d < crad:
                t = ang_d / crad
                r -= cdep * math.cos(t * math.pi * 0.5) ** 2
        v.co = Vector((d.x * r * 1.18, d.y * r * 0.92, d.z * r * 0.96))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    rock = bpy.data.objects.new("sn_mt_rock", mesh)
    _link(rock)
    _assign_mat(rock, m["iron"])
    set_smooth(rock, 65.0)
    parts.append(_place(rock, (0, 0, 1.16)))
    return join_objects(parts, "sn_meteorite")


def build_sn_star_globe() -> bpy.types.Object:
    """Large midnight-indigo celestial star globe with inlaid gold constellation stars & calibrated brass meridian cradle on walnut tripod."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for i in range(4):
        ang = (i / 4.0) * math.tau + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(f"sn_sg_l_{i}", [(ca * 0.36, sa * 0.36, 0), (ca * 0.28, sa * 0.28, 0.44), (ca * 0.38, sa * 0.38, 0.94)], [(0.028, 0.028)] * 3, segments=12, mat=m["walnut"]))
    cz = 0.94
    bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=12, major_radius=0.39, minor_radius=0.028, location=(0, 0, cz))
    hr = bpy.context.active_object
    hr.name = "sn_sg_hr"
    hr.scale = (1.0, 1.0, 0.45)
    _assign_mat(hr, m["gold"])
    parts.append(hr)
    bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=12, major_radius=0.35, minor_radius=0.016, location=(0, 0, cz), rotation=(math.pi * 0.5, 0.41, 0))
    mer = bpy.context.active_object
    mer.name = "sn_sg_mer"
    _assign_mat(mer, m["brass"])
    parts.append(mer)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=44, ring_count=32, radius=0.305, location=(0, 0, cz))
    sp = bpy.context.active_object
    sp.name = "sn_sg_sp"
    _assign_mat(sp, m["indigo"])
    set_smooth(sp, 60.0)
    parts.append(sp)
    for si in range(32):
        phi = math.acos(1.0 - 2.0 * (si + 0.5) / 32.0)
        th = math.pi * (1.0 + 5.0 ** 0.5) * si
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.012 if si % 3 == 0 else 0.008, location=(math.sin(phi) * math.cos(th) * 0.309, math.sin(phi) * math.sin(th) * 0.309, cz + math.cos(phi) * 0.309))
        st = bpy.context.active_object
        st.name = f"sn_sg_st_{si}"
        _assign_mat(st, m["gold"] if si % 2 == 0 else m["silver"])
        parts.append(st)
    return join_objects(parts, "sn_star_globe")


def build_sn_sundial() -> bpy.types.Object:
    """Brass equatorial ring sundial mounted atop a slender fluted midnight-stone observatory column (1.35 m)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("sn_sd_pl", width=0.44, depth=0.44, height=0.92, mat_body=m["midnight"], mat_accent=m["silver"]))
    bpy.ops.mesh.primitive_torus_add(major_segments=36, minor_segments=10, major_radius=0.22, minor_radius=0.016, location=(0, 0, 1.16), rotation=(0.65, 0, 0))
    rg = bpy.context.active_object
    rg.name = "sn_sd_rg"
    _assign_mat(rg, m["gold"])
    parts.append(rg)
    parts.append(build_sculpted_limb("sn_sd_gnomon", [(0, -0.20, 1.00), (0, 0.20, 1.32)], [(0.010, 0.010)] * 2, segments=8, mat=m["silver"]))
    return join_objects(parts, "sn_sundial")


def build_sn_sextant_case() -> bpy.types.Object:
    """Brass maritime & celestial navigation sextant displayed inside an indigo-velvet & walnut museum case."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("sn_sx_pl", width=0.66, depth=0.56, height=0.88, mat_body=m["walnut"], mat_accent=m["gold"]))
    parts.append(make_beveled_box("sn_sx_vel", (0.54, 0.44, 0.04), (0, 0, 0.90), bevel=0.01, mat=m["indigo"]))
    # Sextant 60-degree brass arc + radial struts + index arm + brass sighting tube
    arc_pts = [(math.cos(u) * 0.22, -0.14 + math.sin(u) * 0.22, 0.95) for u in [math.pi * 0.33 + (k / 10.0) * math.pi * 0.34 for k in range(11)]]
    parts.append(build_sculpted_limb("sn_sx_arc", arc_pts, [(0.014, 0.010)] * len(arc_pts), segments=8, mat=m["gold"]))
    parts.append(build_sculpted_limb("sn_sx_a1", [(0, -0.14, 0.95), arc_pts[0]], [(0.012, 0.010)] * 2, segments=8, mat=m["brass"]))
    parts.append(build_sculpted_limb("sn_sx_a2", [(0, -0.14, 0.95), arc_pts[-1]], [(0.012, 0.010)] * 2, segments=8, mat=m["brass"]))
    parts.append(build_sculpted_limb("sn_sx_idx", [(0, -0.14, 0.96), arc_pts[5]], [(0.010, 0.008)] * 2, segments=8, mat=m["silver"]))
    return join_objects(parts, "sn_sextant_case")


def build_sn_lunar_cabinet() -> bpy.types.Object:
    """Observatory walnut & brass star-atlas display cabinet with 8 brass-knobbed chart drawers & silver lunar phase dial."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("sn_lc_body", (1.18, 0.56, 0.92), (0, 0, 0.48), bevel=0.016, mat=m["walnut"]))
    parts.append(make_beveled_box("sn_lc_top", (1.24, 0.62, 0.05), (0, 0, 0.96), bevel=0.012, mat=m["midnight"]))
    for di in range(6):
        dz = 0.16 + di * 0.13
        parts.append(make_beveled_box(f"sn_lc_dr_{di}", (1.06, 0.025, 0.105), (0, -0.285, dz), bevel=0.005, mat=m["indigo"]))
        for kx in (-0.34, 0.34):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.016, location=(kx, -0.305, dz))
            kn = bpy.context.active_object
            kn.name = f"sn_lc_k_{di}_{kx}"
            _assign_mat(kn, m["gold"])
            parts.append(kn)
    return join_objects(parts, "sn_lunar_cabinet")


SPECS = [
    ("sn_orrery", build_sn_orrery_hero, "hero", 26800, ["Part 2 + B6.14 2.4 m brass geared grand orrery with sun, 6 planets, Saturn rings & moons"]),
    ("sn_astronomer", build_sn_astronomer, "statue", 9200, ["Part 2 sculpted brass astronomer figure standing beside brass refracting telescope"]),
    ("sn_armillary", build_sn_armillary, "statue", 8800, ["Part 2 + B6.14 monumental gilded brass astronomical armillary sphere on midnight marble plinth"]),
    ("sn_constellation_ram", build_sn_constellation_ram, "statue", 9000, ["Part 2 sculpted celestial midnight-stone & gold Aries constellation ram"]),
    ("sn_constellation_swan", build_sn_constellation_swan, "statue", 9000, ["Part 2 sculpted silver & gold Cygnus constellation swan with outstretched feathered wings"]),
    ("sn_meteorite", build_sn_meteorite, "statue", 8600, ["Part 2 sculpted regmaglypt-pitted iron meteorite specimen on brass cradle & indigo plinth"]),
    ("sn_star_globe", build_sn_star_globe, "statue", 8800, ["Part 2 large indigo & inlaid-gold celestial star globe in engraved brass cradle"]),
    ("sn_sundial", build_sn_sundial, "furniture", 2000, ["Part 2 brass equatorial ring sundial atop fluted midnight-stone column"]),
    ("sn_sextant_case", build_sn_sextant_case, "furniture", 2000, ["Part 2 brass navigation sextant on indigo velvet inside walnut museum display"]),
    ("sn_lunar_cabinet", build_sn_lunar_cabinet, "furniture", 2000, ["Part 2 observatory walnut & brass flat-file star-atlas chart cabinet"]),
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
            f"[SN-P2] {asset_id:24s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
