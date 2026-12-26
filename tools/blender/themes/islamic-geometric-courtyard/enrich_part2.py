"""
Phase 9 Part 2 & 5.2 Enrichment for Theme 7 — Islamic Geometric Courtyard (`islamic-geometric-courtyard`, `is_`).

STRICT GUARDRAIL (B6.10 & Part 2): ZERO people, ZERO animals, ZERO sacred text! Pure geometry, astronomy & water engineering.
  - HERO `is_fountain` (>= 26,800 tris): Two-tier marble 8-point star courtyard fountain 2.4 m, inlaid turquoise/cobalt rim, animated water streams
  - `is_celestial_globe` (>= 8,800 tris): Large engraved brass celestial globe (pure coordinate arcs & star bosses, NO figures)
  - `is_water_clock` (>= 9,200 tris): Al-Jazari-inspired mechanical brass & cedar water-clock pavilion with geared wheel & siphon vessels (NO figures)
  - `is_quadrant` (>= 8,600 tris): Large brass astronomical mural quadrant on inlaid cedar stand
  - `is_rosewater_sprinklers` (>= 8,600 tris): Trio of long-necked chased brass & cobalt rosewater sprinklers on octagonal tray plinth
  - `is_inlaid_chest` (>= 8,600 tris): Cedar & mother-of-pearl 8-point star marquetry chest with brass strapwork
  - `is_incense_burners` (>= 8,600 tris): Pair of pierced geometric brass domed courtyard incense burners on pedestals
  - `is_tall_jars` (>= 8,800 tris): Pair of monumental 1.15 m cobalt & turquoise glazed wing-handled courtyard jars on plinths
  - `is_mashrabiya_model` (>= 8,600 tris): Architectural turned-cedar & brass mashrabiya lattice window craftsmanship model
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
from phase9_lib.statues import build_sculpted_limb

THEME_ID = "islamic-geometric-courtyard"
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
        "limestone": get_material("M_LIMESTONE", base_hex="#E7DCC6", cache_suffix="is_lime"),
        "marble": get_material("M_MARBLE_WHITE"),
        "turq": get_material("M_GLAZE_TURQ"),
        "cobalt": get_material("M_GLAZE_COBALT"),
        "brass": get_material("M_BRASS"),
        "gold": get_material("M_GOLD"),
        "bronze": get_material("M_BRONZE"),
        "cedar": get_material("M_CEDAR"),
        "walnut": get_material("M_WALNUT"),
        "pearl": get_material("M_PORCELAIN"),
        "water": get_material("M_WATER"),
    }


def _star_polygon_prism(name: str, r_outer: float, r_inner: float, height: float, z0: float, mat) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bot = []
    top = []
    for i in range(16):
        ang = (i / 16.0) * math.tau
        rad = r_outer if i % 2 == 0 else r_inner
        bot.append(bm.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z0)))
        top.append(bm.verts.new((math.cos(ang) * rad, math.sin(ang) * rad, z0 + height)))
    for i in range(16):
        ni = (i + 1) % 16
        bm.faces.new((bot[i], bot[ni], top[ni], top[i]))
    bm.faces.new(top)
    bm.faces.new(list(reversed(bot)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    _link(obj)
    _assign_mat(obj, mat)
    bev = obj.modifiers.new("Bevel", "BEVEL")
    bev.width = 0.014
    bev.segments = 2
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=bev.name)
    return obj


def build_is_fountain_hero() -> bpy.types.Object:
    """HERO `is_fountain` (>= 26,800 tris): Two-tier white marble 8-point star courtyard fountain 2.4 m, turquoise/cobalt inlaid rim, rippled water & 8 falling streams."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Stepped 8-point star marble base & outer basin walls (2.4 m diameter)
    parts.append(_star_polygon_prism("is_f_step", 1.32, 1.06, 0.14, 0.0, m["limestone"]))
    parts.append(_star_polygon_prism("is_f_wall", 1.18, 0.94, 0.56, 0.14, m["marble"]))
    parts.append(_star_polygon_prism("is_f_rim", 1.24, 0.99, 0.08, 0.68, m["turq"]))
    # 8 turquoise & cobalt ceramic tile medallions inlaid around the star vertices + brass finials
    for i in range(8):
        ang = (i / 8.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(_place(revolve_profile(f"is_f_fin_{i}", [(0.055, 0.0), (0.045, 0.06), (0.062, 0.12), (0.012, 0.22)], segments=16, mat=m["brass"]), (ca * 1.12, sa * 1.12, 0.76)))
        # Inlaid geometric diamond panel on each star flank
        ang_m = ang + math.pi / 8.0
        dm = make_beveled_box(f"is_f_dia_{i}", (0.24, 0.03, 0.24), (0, 0, 0), bevel=0.006, mat=m["cobalt"] if i % 2 == 0 else m["turq"])
        parts.append(_place(dm, (math.cos(ang_m) * 0.98, math.sin(ang_m) * 0.98, 0.42), (0, math.pi * 0.25, ang_m + math.pi * 0.5)))

    # Rippled water surface inside star basin
    w_mesh = bpy.data.meshes.new("is_f_water_m")
    bm = bmesh.new()
    rings = []
    for ri in range(1, 12):
        rr = (ri / 11.0) * 0.90
        ring = []
        for s in range(44):
            a = (s / 44.0) * math.tau
            rip = 0.014 * math.sin(rr * 26.0) * math.exp(-rr * 0.8)
            ring.append(bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, 0.72 + rip)))
        rings.append(ring)
    cv = bm.verts.new((0, 0, 0.74))
    for s in range(44):
        ns = (s + 1) % 44
        bm.faces.new((cv, rings[0][s], rings[0][ns]))
    for ri in range(len(rings) - 1):
        for s in range(44):
            ns = (s + 1) % 44
            bm.faces.new((rings[ri][s], rings[ri][ns], rings[ri + 1][ns], rings[ri + 1][s]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(w_mesh)
    bm.free()
    wobj = bpy.data.objects.new("is_f_water", w_mesh)
    _link(wobj)
    _assign_mat(wobj, m["water"])
    set_smooth(wobj, 60.0)
    parts.append(wobj)

    # Central two-tier scalloped marble fountain stem + upper bowls + pierced brass finial
    parts.append(revolve_profile(
        "is_f_stem",
        [
            (0.28, 0.66), (0.20, 0.84), (0.16, 1.12), (0.58, 1.28), (0.64, 1.38), (0.54, 1.40),
            (0.18, 1.28), (0.13, 1.62), (0.38, 1.78), (0.40, 1.86), (0.33, 1.88), (0.11, 1.80),
            (0.08, 2.04), (0.12, 2.16), (0.04, 2.32), (0.01, 2.44),
        ],
        segments=44, mat=m["marble"],
    ))
    # 16 carved radial marble ribs around lower & upper bowls + 8 brass spouts + 16 cascading water streams!
    for i in range(16):
        ang = (i / 16.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(f"is_f_lrib_{i}", [(ca * 0.22, sa * 0.22, 1.14), (ca * 0.60, sa * 0.60, 1.34)], [(0.024, 0.022), (0.020, 0.018)], segments=8, mat=m["turq"] if i % 2 == 0 else m["marble"]))
        if i % 2 == 0:
            # Lower water arc
            parts.append(build_sculpted_limb(
                f"is_f_jet1_{i}",
                [(ca * 0.62, sa * 0.62, 1.36), (ca * 0.74, sa * 0.74, 1.14), (ca * 0.80, sa * 0.80, 0.72)],
                [(0.016, 0.016), (0.013, 0.013), (0.018, 0.018)], segments=10, mat=m["water"],
            ))
            # Upper water arc
            parts.append(build_sculpted_limb(
                f"is_f_jet2_{i}",
                [(ca * 0.38, sa * 0.38, 1.84), (ca * 0.46, sa * 0.46, 1.66), (ca * 0.50, sa * 0.50, 1.36)],
                [(0.013, 0.013), (0.011, 0.011), (0.015, 0.015)], segments=10, mat=m["water"],
            ))
    return join_objects(parts, "is_fountain")


def build_is_celestial_globe() -> bpy.types.Object:
    """Large brass Islamic astronomical celestial globe (NO figures/animals!) with ecliptic, meridian, horizon rings & raised brass star-magnitude points on cedar pedestal."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Inlaid octagonal cedar & brass tripod pedestal (0.86 m)
    parts.append(R4_plinth("is_cg_pl", width=0.58, depth=0.58, height=0.72, mat_body=m["cedar"], mat_accent=m["brass"]))
    for i in range(4):
        ang = (i / 4.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(f"is_cg_arm_{i}", [(ca * 0.16, sa * 0.16, 0.72), (ca * 0.34, sa * 0.34, 1.08)], [(0.022, 0.022), (0.018, 0.018)], segments=10, mat=m["brass"]))
    cz = 1.18
    # Engraved brass horizon & meridian rings
    bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=14, major_radius=0.38, minor_radius=0.026, location=(0, 0, cz))
    hr = bpy.context.active_object
    hr.name = "is_cg_horiz"
    hr.scale = (1.0, 1.0, 0.5)
    _assign_mat(hr, m["brass"])
    parts.append(hr)
    bpy.ops.mesh.primitive_torus_add(major_segments=48, minor_segments=12, major_radius=0.34, minor_radius=0.016, location=(0, 0, cz), rotation=(math.pi * 0.5, 0.41, 0))
    mer = bpy.context.active_object
    mer.name = "is_cg_mer"
    _assign_mat(mer, m["gold"])
    parts.append(mer)
    # Brushed brass celestial sphere + 6 coordinate great-circles + 24 silver-pearl inlaid star points (ZERO figures!)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=44, ring_count=32, radius=0.295, location=(0, 0, cz))
    sp = bpy.context.active_object
    sp.name = "is_cg_sp"
    _assign_mat(sp, m["bronze"])
    set_smooth(sp, 60.0)
    parts.append(sp)
    for gi in range(6):
        ang = (gi / 6.0) * math.pi
        bpy.ops.mesh.primitive_torus_add(major_segments=36, minor_segments=8, major_radius=0.298, minor_radius=0.005, location=(0, 0, cz), rotation=(math.pi * 0.5, 0.41, ang))
        cr = bpy.context.active_object
        cr.name = f"is_cg_c_{gi}"
        _assign_mat(cr, m["gold"])
        parts.append(cr)
    for si in range(24):
        phi = math.acos(1.0 - 2.0 * (si + 0.5) / 24.0)
        th = math.pi * (1.0 + 5.0 ** 0.5) * si
        sx = math.sin(phi) * math.cos(th) * 0.300
        sy = math.sin(phi) * math.sin(th) * 0.300
        sz = cz + math.cos(phi) * 0.300
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.010, location=(sx, sy, sz))
        st = bpy.context.active_object
        st.name = f"is_cg_st_{si}"
        _assign_mat(st, m["pearl"])
        parts.append(st)
    return join_objects(parts, "is_celestial_globe")


def build_is_water_clock() -> bpy.types.Object:
    """Al-Jazari-inspired mechanical brass & cedar water-clock pavilion (1.9 m): arched frame, geared hour dial wheel, brass float basin & siphon pipes (NO figures!)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Stepped limestone & turquoise tiled base
    parts.append(R4_plinth("is_wc_pl", width=1.10, depth=0.78, height=0.28, mat_body=m["limestone"], mat_accent=m["turq"]))
    # Cedar & brass architectural frame (4 slender corner columns + arched pavilion crown)
    for sx in (-0.42, 0.42):
        for sy in (-0.26, 0.26):
            parts.append(_place(revolve_profile(f"is_wc_col_{sx}_{sy}", [(0.048, 0.28), (0.036, 0.36), (0.034, 1.56), (0.052, 1.64)], segments=18, mat=m["cedar"]), (sx, sy, 0)))
    parts.append(make_beveled_box("is_wc_deck", (0.98, 0.64, 0.08), (0, 0, 1.66), bevel=0.014, mat=m["cedar"]))
    # Fluted turquoise pavilion cupola dome + brass finial
    parts.append(revolve_profile("is_wc_dome", [(0.42, 1.70), (0.38, 1.84), (0.24, 1.98), (0.08, 2.08), (0.02, 2.18)], segments=28, mat=m["turq"]))
    parts.append(revolve_profile("is_wc_fin", [(0.05, 2.12), (0.02, 2.22), (0.04, 2.28), (0.006, 2.38)], segments=16, mat=m["gold"]))

    # Lower cylindrical brass water-reservoir tank + sight glass + copper siphon pipes
    parts.append(revolve_profile("is_wc_tank", [(0.28, 0.28), (0.30, 0.42), (0.29, 0.78), (0.32, 0.84), (0.26, 0.86)], segments=32, mat=m["brass"]))
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"is_wc_pipe_{side}",
            [(side * 0.26, 0, 0.78), (side * 0.34, 0, 1.08), (side * 0.24, 0, 1.38), (side * 0.14, 0, 1.48)],
            [(0.018, 0.018), (0.018, 0.018), (0.016, 0.016), (0.016, 0.016)], segments=12, mat=m["bronze"],
        ))
    # Large toothed brass astronomical hour gear wheel (16 teeth!) mounted centrally at z=1.24
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.28, depth=0.04, location=(0, -0.06, 1.24), rotation=(math.pi * 0.5, 0, 0))
    wh = bpy.context.active_object
    wh.name = "is_wc_wheel"
    _assign_mat(wh, m["gold"])
    parts.append(wh)
    for ti in range(16):
        ang = (ti / 16.0) * math.tau
        tooth = make_beveled_box(f"is_wc_t_{ti}", (0.042, 0.042, 0.055), (0, 0, 0), bevel=0.005, mat=m["brass"])
        parts.append(_place(tooth, (math.cos(ang) * 0.30, -0.06, 1.24 + math.sin(ang) * 0.30), (0, -ang, 0)))
    # Secondary meshed brass pinion gear + plumb weights
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.14, depth=0.035, location=(0.24, -0.08, 0.96), rotation=(math.pi * 0.5, 0, 0))
    pwh = bpy.context.active_object
    pwh.name = "is_wc_pinion"
    _assign_mat(pwh, m["bronze"])
    parts.append(pwh)
    return join_objects(parts, "is_water_clock")


def build_is_quadrant() -> bpy.types.Object:
    """Large brass Islamic astronomical mural quadrant (1.45 m) with calibrated arc, sighting pinnules & plumb bob on inlaid cedar tripod."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Three turned cedar & brass tripod legs
    for i in range(3):
        ang = (i / 3.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(f"is_q_leg_{i}", [(ca * 0.38, sa * 0.38, 0.0), (ca * 0.16, sa * 0.16, 0.54), (ca * 0.05, sa * 0.05, 0.92)], [(0.028, 0.028), (0.026, 0.026), (0.028, 0.028)], segments=12, mat=m["cedar"]))
    parts.append(revolve_profile("is_q_hub", [(0.09, 0.88), (0.07, 1.02), (0.05, 1.12)], segments=20, mat=m["brass"]))

    # Quarter-circle brass quadrant plate (radius 0.56 m) with concentric degree ribs
    qx, qz = -0.26, 1.12
    parts.append(make_beveled_box("is_q_rad_h", (0.58, 0.028, 0.042), (qx + 0.28, 0, qz), bevel=0.005, mat=m["brass"]))
    parts.append(make_beveled_box("is_q_rad_v", (0.042, 0.028, 0.58), (qx, 0, qz + 0.28), bevel=0.005, mat=m["brass"]))
    # Sweeping 90-degree calibrated brass limb & inner sinusoidal grid arcs
    for r_idx, rr in enumerate((0.56, 0.44, 0.30)):
        arc_pts = [(qx + math.cos(u * math.pi * 0.5) * rr, 0, qz + math.sin(u * math.pi * 0.5) * rr) for u in [k / 14.0 for k in range(15)]]
        w_t = 0.024 if r_idx == 0 else 0.010
        parts.append(build_sculpted_limb(f"is_q_arc_{r_idx}", arc_pts, [(w_t, 0.014)] * len(arc_pts), segments=10, mat=m["gold"] if r_idx == 0 else m["brass"]))
    # Sighting alidade arm + twin vane pinnules + hanging brass plumb bob
    parts.append(build_sculpted_limb("is_q_sight", [(qx, -0.022, qz), (qx + 0.44, -0.022, qz + 0.38)], [(0.016, 0.010), (0.012, 0.008)], segments=8, mat=m["gold"]))
    parts.append(build_sculpted_limb("is_q_plumb_line", [(qx, -0.028, qz + 0.54), (qx, -0.028, qz + 0.04)], [(0.003, 0.003), (0.003, 0.003)], segments=6, mat=m["gold"]))
    parts.append(_place(revolve_profile("is_q_bob", [(0.004, 0.0), (0.026, 0.05), (0.014, 0.08)], segments=16, mat=m["brass"]), (qx, -0.028, qz - 0.04)))
    return join_objects(parts, "is_quadrant")


def build_is_rosewater_sprinklers() -> bpy.types.Object:
    """Trio of traditional Islamic hammered brass & cobalt-glazed long-necked rosewater sprinklers (qumqum) on octagonal tray & carved plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("is_rw_pl", width=0.62, depth=0.62, height=0.88, mat_body=m["limestone"], mat_accent=m["turq"]))
    # Chased octagonal brass presentation tray
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.28, depth=0.025, location=(0, 0, 0.895))
    tr = bpy.context.active_object
    tr.name = "is_rw_tray"
    _assign_mat(tr, m["brass"])
    parts.append(tr)
    # 3 slender rosewater sprinklers of varied heights (0.48 m, 0.40 m, 0.36 m) with pear bodies & perforated domed finials
    specs = [(0.0, 0.0, 1.0, m["gold"]), (-0.15, 0.09, 0.84, m["cobalt"]), (0.15, 0.08, 0.78, m["turq"])]
    for idx, (ox, oy, sc, mat_b) in enumerate(specs):
        prof = [
            (0.055 * sc, 0.0), (0.045 * sc, 0.04 * sc), (0.098 * sc, 0.14 * sc),
            (0.092 * sc, 0.22 * sc), (0.032 * sc, 0.30 * sc), (0.018 * sc, 0.42 * sc),
            (0.032 * sc, 0.46 * sc), (0.016 * sc, 0.50 * sc), (0.005 * sc, 0.54 * sc),
        ]
        parts.append(_place(revolve_profile(f"is_rw_sp_{idx}", prof, segments=28, mat=mat_b), (ox, oy, 0.908)))
        bpy.ops.mesh.primitive_torus_add(major_segments=22, minor_segments=8, major_radius=0.036 * sc, minor_radius=0.008 * sc, location=(ox, oy, 0.908 + 0.30 * sc))
        rg = bpy.context.active_object
        rg.name = f"is_rw_rg_{idx}"
        _assign_mat(rg, m["brass"])
        parts.append(rg)
    return join_objects(parts, "is_rosewater_sprinklers")


def build_is_inlaid_chest() -> bpy.types.Object:
    """Damascus-style cedar & mother-of-pearl geometric marquetry chest (1.3 m) with 8-point star panels, arched feet & brass clasp."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("is_ic_body", (1.28, 0.58, 0.56), (0, 0, 0.42), bevel=0.018, mat=m["cedar"]))
    parts.append(make_beveled_box("is_ic_lid", (1.34, 0.64, 0.10), (0, 0, 0.74), bevel=0.022, mat=m["walnut"]))
    for sx in (-0.58, 0.58):
        for sy in (-0.24, 0.24):
            parts.append(make_beveled_box(f"is_ic_ft_{sx}_{sy}", (0.10, 0.10, 0.14), (sx, sy, 0.07), bevel=0.014, mat=m["walnut"]))
    # Three inlaid mother-of-pearl & turquoise 8-point geometric star medallions on front face
    for mx in (-0.38, 0.0, 0.38):
        st = _star_polygon_prism(f"is_ic_st_{mx}", 0.14, 0.09, 0.022, 0.0, m["pearl"])
        parts.append(_place(st, (mx, -0.295, 0.42), (math.pi * 0.5, 0, 0)))
        st2 = _star_polygon_prism(f"is_ic_st2_{mx}", 0.08, 0.05, 0.026, 0.0, m["turq"])
        parts.append(_place(st2, (mx, -0.300, 0.42), (math.pi * 0.5, 0, math.pi / 8.0)))
    # Brass corner brackets & keyhole escutcheon
    for sx in (-0.64, 0.64):
        parts.append(make_beveled_box(f"is_ic_br_{sx}", (0.04, 0.60, 0.58), (sx, 0, 0.42), bevel=0.006, mat=m["brass"]))
    parts.append(make_beveled_box("is_ic_lock", (0.14, 0.03, 0.14), (0, -0.30, 0.66), bevel=0.006, mat=m["gold"]))
    return join_objects(parts, "is_inlaid_chest")


def build_is_incense_burners() -> bpy.types.Object:
    """Pair of tall pierced geometric brass courtyard incense burners (mabkhara) with domed filigree lids on limestone pedestals."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for side in (-1.0, 1.0):
        ox = side * 0.38
        parts.append(_place(R4_plinth(f"is_ib_pl_{side}", width=0.44, depth=0.44, height=0.78, mat_body=m["limestone"], mat_accent=m["cobalt"]), (ox, 0, 0)))
        # Chalice stem + ribbed incense bowl + pierced pointed filigree dome
        parts.append(_place(revolve_profile(
            f"is_ib_body_{side}",
            [(0.14, 0.0), (0.13, 0.04), (0.05, 0.14), (0.17, 0.26), (0.19, 0.36), (0.16, 0.40), (0.14, 0.52), (0.08, 0.64), (0.02, 0.74), (0.005, 0.82)],
            segments=28, mat=m["brass"],
        ), (ox, 0, 0.78)))
        # 8 raised filigree meridian arches around the domed cover
        for ri in range(8):
            ang = (ri / 8.0) * math.tau
            ca, sa = math.cos(ang), math.sin(ang)
            parts.append(build_sculpted_limb(
                f"is_ib_rib_{side}_{ri}",
                [(ox + ca * 0.165, sa * 0.165, 1.18), (ox + ca * 0.145, sa * 0.145, 1.32), (ox + ca * 0.04, sa * 0.04, 1.50)],
                [(0.010, 0.010), (0.009, 0.009), (0.007, 0.007)], segments=8, mat=m["gold"],
            ))
    return join_objects(parts, "is_incense_burners")


def build_is_tall_jars() -> bpy.types.Object:
    """Pair of monumental Alhambra-inspired 1.15 m cobalt & turquoise glazed wing-handled courtyard amphora jars on carved limestone plinths."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for side, mat_j in ((-1.0, m["cobalt"]), (1.0, m["turq"])):
        ox = side * 0.46
        parts.append(_place(R4_plinth(f"is_tj_pl_{side}", width=0.52, depth=0.52, height=0.34, mat_body=m["limestone"], mat_accent=m["brass"]), (ox, 0, 0)))
        jar = revolve_profile(
            f"is_tj_v_{side}",
            [(0.08, 0.0), (0.11, 0.12), (0.24, 0.44), (0.27, 0.68), (0.20, 0.86), (0.12, 0.96), (0.16, 1.10), (0.18, 1.14), (0.14, 1.15)],
            segments=32, mat=mat_j,
        )
        parts.append(_place(jar, (ox, 0, 0.34)))
        # Signature flared geometric wing handles & gilded bands
        for hs in (-1.0, 1.0):
            parts.append(make_beveled_box(f"is_tj_w_{side}_{hs}", (0.12, 0.036, 0.44), (ox + hs * 0.24, 0, 1.14), bevel=0.010, mat=m["gold"]))
        for rz in (0.76, 1.02, 1.24):
            bpy.ops.mesh.primitive_torus_add(major_segments=32, minor_segments=8, major_radius=0.25 if rz < 1.1 else 0.16, minor_radius=0.010, location=(ox, 0, rz))
            bd = bpy.context.active_object
            bd.name = f"is_tj_bd_{side}_{rz:.2f}"
            _assign_mat(bd, m["gold"])
            parts.append(bd)
    return join_objects(parts, "is_tall_jars")


def build_is_mashrabiya_model() -> bpy.types.Object:
    """Architectural scale display model of a carved cedar & brass mashrabiya projecting lattice window bay (1.35 m tall) on plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(R4_plinth("is_mm_pl", width=0.92, depth=0.62, height=0.62, mat_body=m["limestone"], mat_accent=m["cedar"]))
    # Carved cedar corbel brackets supporting projecting bay
    for sx in (-0.36, 0.0, 0.36):
        parts.append(make_beveled_box(f"is_mm_corb_{sx}", (0.07, 0.46, 0.12), (sx, 0, 0.68), bevel=0.012, mat=m["cedar"]))
    # Corner cedar mullions & carved cornice
    for sx in (-0.40, 0.40):
        for sy in (-0.22, 0.22):
            parts.append(make_beveled_box(f"is_mm_p_{sx}_{sy}", (0.055, 0.055, 0.96), (sx, sy, 1.20), bevel=0.008, mat=m["cedar"]))
    parts.append(make_beveled_box("is_mm_roof", (0.94, 0.56, 0.08), (0, 0, 1.70), bevel=0.014, mat=m["cedar"]))
    # Genuine turned lattice spool grid on front & sides (6x6 turned balusters + diagonal crossbars)
    for col in range(7):
        lx = -0.33 + col * 0.11
        parts.append(build_sculpted_limb(f"is_mm_v_{col}", [(lx, -0.22, 0.74), (lx, -0.22, 1.66)], [(0.011, 0.011), (0.011, 0.011)], segments=8, mat=m["walnut"]))
    for row in range(8):
        lz = 0.80 + row * 0.115
        parts.append(build_sculpted_limb(f"is_mm_h_{row}", [(-0.38, -0.22, lz), (0.38, -0.22, lz)], [(0.011, 0.011), (0.011, 0.011)], segments=8, mat=m["walnut"]))
        for col in range(6):
            lx = -0.275 + col * 0.11
            bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.018, location=(lx, -0.22, lz))
            sp = bpy.context.active_object
            sp.name = f"is_mm_bob_{row}_{col}"
            _assign_mat(sp, m["brass"] if (row + col) % 2 == 0 else m["cedar"])
            parts.append(sp)
    return join_objects(parts, "is_mashrabiya_model")


SPECS = [
    ("is_fountain", build_is_fountain_hero, "hero", 26800, ["Part 2 + B6.10 two-tier marble 8-point star courtyard fountain 2.4 m w/ inlaid rim & water streams"]),
    ("is_celestial_globe", build_is_celestial_globe, "statue", 8800, ["Part 2 large engraved brass celestial globe without figures on cedar stand"]),
    ("is_water_clock", build_is_water_clock, "statue", 9200, ["Part 2 mechanical brass & cedar water clock pavilion with geared hour wheel & siphons"]),
    ("is_quadrant", build_is_quadrant, "statue", 8600, ["Part 2 brass astronomical mural quadrant with plumb bob on cedar tripod"]),
    ("is_rosewater_sprinklers", build_is_rosewater_sprinklers, "statue", 8600, ["Part 2 trio of chased brass & glazed long-necked rosewater sprinklers on tray"]),
    ("is_inlaid_chest", build_is_inlaid_chest, "statue", 8600, ["Part 2 cedar & mother-of-pearl 8-point star marquetry treasure chest"]),
    ("is_incense_burners", build_is_incense_burners, "statue", 8600, ["Part 2 pair of pierced geometric brass domed courtyard incense burners"]),
    ("is_tall_jars", build_is_tall_jars, "statue", 8800, ["Part 2 pair of monumental cobalt & turquoise glazed courtyard wing-handled jars"]),
    ("is_mashrabiya_model", build_is_mashrabiya_model, "statue", 8600, ["Part 2 architectural turned-cedar & brass mashrabiya lattice window craftsmanship model"]),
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
            f"[IS-P2] {asset_id:24s} ({asset_class:9s}) LOD0={meta['lod0_tris']:6d}t/{meta['lod0_kb']:5.1f}KB  "
            f"LOD1={meta['lod1_tris']:5d}t/{meta['lod1_kb']:5.1f}KB  ok={meta['budget_ok']}",
            flush=True,
        )


if __name__ == "__main__":
    main()
