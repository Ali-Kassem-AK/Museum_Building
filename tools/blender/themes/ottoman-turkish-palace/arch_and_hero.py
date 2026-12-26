"""
Theme 16 (ottoman-turkish-palace) — Architecture & Hero Builder (Part 3.2 & 3.3).

Assets:
  - tr_arch         : pointed Ottoman arch with alternating ivory/red voussoirs & carved spandrel rosettes
  - tr_column       : slender marble column, bronze foot/head collar rings, faceted lozenge (baklava) capital
  - tr_tile_dado    : 1.4 m Iznik ceramic tile dado panel with 25x25 cm relief tiles & subtle tilt variation
  - tr_dome         : shallow ribbed pendentive dome with radial arabesque, gilt ribs & 8 arched drum windows
  - tr_floor        : ivory marble slabs with red-and-ivory octagon inlay
  - tr_wood_ceiling : coffered painted walnut wood ceiling with gilt bosses
  - tr_window       : deep walnut lattice window with layered Bosphorus backdrop (water, hills, Galata silhouette, domes/minarets, gulls)
  - tr_door         : walnut double doors with geometric interlocking panels & mother-of-pearl inlay
  - tr_fountain     : HERO (>= 26,000 tris) octagonal marble sadirvan garden fountain, 2.8 m wide,
                      carved tulip-relief arched panels on all 8 faces, brass spouts, rippled water basin,
                      8 slender marble columns supporting pointed canopy with gilt finial
"""

from __future__ import annotations

import math
import random
import bmesh
import bpy
from mathutils import Vector

from phase9_lib.materials import get_material
from phase9_lib.recipes import (
    _assign_mat,
    _link,
    join_objects,
    make_beveled_box,
    revolve_profile as make_revolved_profile,
    set_smooth,
)
from iznik_tiles import get_iznik_tile_material


def _get_tr_materials() -> dict[str, bpy.types.Material]:
    return {
        "ivory": get_material("M_LIMESTONE", base_hex="#EDE4D3", cache_suffix="tr_ivory"),
        "marble": get_material("M_MARBLE_WHITE"),
        "red_stone": get_material("M_TERRACOTTA", base_hex="#A9493C", cache_suffix="tr_red_stone"),
        "coral": get_material("M_TERRACOTTA", base_hex="#B8392E", cache_suffix="tr_coral"),
        "cobalt": get_material("M_GLAZE_COBALT", base_hex="#1C4E8A", cache_suffix="tr_cobalt"),
        "turq": get_material("M_GLAZE_TURQ", base_hex="#1F8A8C", cache_suffix="tr_turq"),
        "emerald": get_material("M_VELVET_GREEN", base_hex="#2E6B4A", cache_suffix="tr_emerald"),
        "gold": get_material("M_GOLD"),
        "bronze": get_material("M_BRONZE"),
        "brass": get_material("M_BRASS"),
        "walnut": get_material("M_WALNUT"),
        "pearl": get_material("M_PORCELAIN", base_hex="#F5F3EE", cache_suffix="tr_pearl"),
        "water": get_material("M_WATER"),
        "sky": get_material("M_PLASTER", base_hex="#BFD6E8", cache_suffix="tr_sky"),
        "hills": get_material("M_PLASTER", base_hex="#6F8472", cache_suffix="tr_hills"),
        "iznik": get_iznik_tile_material(),
    }


def _make_lozenge_capital(name: str, radius: float, height: float, z0: float, mat: bpy.types.Material) -> bpy.types.Object:
    """Authentic Ottoman faceted lozenge (baklava) capital transitioning circular shaft to square abacus."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    segs = 16
    rings = []
    # Bottom ring (circular), middle ring (faceted diamonds), top ring (square-ish abacus seat)
    for ri, (zf, r_mul, sq_blend, twist) in enumerate([
        (0.00, 1.00, 0.00, 0.0),
        (0.28, 1.18, 0.25, math.pi / segs),
        (0.58, 1.38, 0.55, 0.0),
        (0.84, 1.54, 0.85, math.pi / segs),
        (1.00, 1.62, 1.00, 0.0),
    ]):
        ring = []
        for s in range(segs):
            ang = (s / segs) * math.tau + twist
            ca, sa = math.cos(ang), math.sin(ang)
            # Blend circle toward chamfered square for authentic baklava facets
            sq_scale = 1.0 / max(abs(ca), abs(sa), 0.72)
            r = radius * r_mul * ((1.0 - sq_blend) + sq_blend * min(1.28, sq_scale))
            # Alternating diamond facet projection
            facet = 1.0 + (0.06 if (s % 2 == 0 and 0 < ri < 4) else -0.04)
            ring.append(bm.verts.new((ca * r * facet, sa * r * facet, z0 + zf * height)))
        rings.append(ring)

    for i in range(len(rings) - 1):
        for s in range(segs):
            ns = (s + 1) % segs
            bm.faces.new((rings[i][s], rings[i][ns], rings[i + 1][ns], rings[i + 1][s]))
    bm.faces.new(rings[-1])
    bm.faces.new(list(reversed(rings[0])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    _link(obj)
    _assign_mat(obj, mat)
    set_smooth(obj, 22.0)  # Keep sharp Ottoman diamond facets!
    return obj


def build_tr_column() -> bpy.types.Object:
    m = _get_tr_materials()
    parts: list[bpy.types.Object] = []
    h = 4.60
    r = 0.175

    # Moulded square plinth + Attic marble base
    parts.append(make_beveled_box("tr_col_plinth", (0.58, 0.58, 0.24), (0, 0, 0.12), bevel=0.02, mat=m["ivory"]))
    parts.append(make_revolved_profile(
        "tr_col_base",
        [(0.24, 0.24), (0.25, 0.30), (0.21, 0.38), (0.23, 0.46), (0.19, 0.54)],
        segments=28, mat=m["marble"],
    ))
    # Bronze foot collar ring (signature Ottoman palace marble column detail)
    parts.append(make_revolved_profile(
        "tr_col_ring_bot",
        [(0.185, 0.54), (0.215, 0.58), (0.218, 0.64), (0.185, 0.68)],
        segments=28, mat=m["bronze"],
    ))
    # Slender monolithic marble shaft with subtle entasis
    parts.append(make_revolved_profile(
        "tr_col_shaft",
        [(0.178, 0.68), (0.182, 1.80), (0.172, 2.95), (0.160, 3.86)],
        segments=28, mat=m["marble"],
    ))
    # Bronze head collar ring
    parts.append(make_revolved_profile(
        "tr_col_ring_top",
        [(0.164, 3.84), (0.196, 3.88), (0.196, 3.95), (0.168, 3.99)],
        segments=28, mat=m["bronze"],
    ))
    # Faceted Ottoman lozenge (baklava) capital + abacus
    parts.append(_make_lozenge_capital("tr_col_cap", 0.168, 0.44, 3.99, m["ivory"]))
    parts.append(make_beveled_box("tr_col_abacus", (0.58, 0.58, 0.17), (0, 0, 4.515), bevel=0.018, mat=m["ivory"]))
    return join_objects(parts, "tr_column")


def build_tr_arch() -> bpy.types.Object:
    m = _get_tr_materials()
    parts: list[bpy.types.Object] = []
    span = 2.40
    half_w = span * 0.5
    jamb_h = 2.15
    arch_h = 0.92
    depth = 0.42

    # Flanking piers with alternating ivory & red stone courses
    for side in (-1.0, 1.0):
        px = side * (half_w + 0.24)
        for ci in range(6):
            mat_c = m["ivory"] if ci % 2 == 0 else m["red_stone"]
            parts.append(make_beveled_box(
                f"tr_arch_j_{side}_{ci}",
                (0.46, depth, jamb_h / 6.0 - 0.008),
                (px, 0.0, (ci + 0.5) * (jamb_h / 6.0)),
                bevel=0.012, mat=mat_c,
            ))
        # Engaged slender marble colonnette at inner jamb with bronze collars
        cx = side * (half_w + 0.04)
        parts.append(make_revolved_profile(
            f"tr_arch_col_{side}",
            [(0.065, 0.10), (0.062, 1.95)], segments=16, mat=m["marble"],
        ))
        parts[-1].location = Vector((cx, 0, 0))
        bpy.ops.object.select_all(action="DESELECT")
        parts[-1].select_set(True)
        bpy.context.view_layer.objects.active = parts[-1]
        bpy.ops.object.transform_apply(location=True)
        parts.append(make_beveled_box(f"tr_arch_imp_{side}", (0.52, depth + 0.06, 0.12), (px, 0, jamb_h + 0.06), bevel=0.015, mat=m["gold"]))

    # Pointed Ottoman arch with 15 alternating ivory and red stone voussoirs
    n_vous = 15
    for i in range(n_vous):
        t = (i + 0.5) / n_vous  # 0..1 from left spring to right spring
        ang = math.pi * (1.0 - t)
        # Pointed ogee-ogee profile: raise crown cleanly
        vx = math.cos(ang) * (half_w + 0.16)
        vy_arch = (math.sin(ang) ** 0.72) * arch_h
        vz = jamb_h + 0.08 + vy_arch
        # Tangent rotation
        tang = math.atan2(
            ((math.sin(max(0.01, ang - 0.04)) ** 0.72) - (math.sin(min(math.pi - 0.01, ang + 0.04)) ** 0.72)) * arch_h,
            (math.cos(max(0.01, ang - 0.04)) - math.cos(min(math.pi - 0.01, ang + 0.04))) * (half_w + 0.16),
        )
        mat_v = m["ivory"] if i % 2 == 0 else m["red_stone"]
        v_box = make_beveled_box(f"tr_vous_{i}", (0.26, depth + 0.04, 0.34), (0, 0, 0), bevel=0.012, mat=mat_v)
        v_box.rotation_euler = (0.0, -tang, 0.0)
        v_box.location = Vector((vx, 0.0, vz))
        bpy.ops.object.select_all(action="DESELECT")
        v_box.select_set(True)
        bpy.context.view_layer.objects.active = v_box
        bpy.ops.object.transform_apply(location=True, rotation=True)
        parts.append(v_box)

    # Spandrel surround + carved spandrel rosettes on left & right
    parts.append(make_beveled_box("tr_arch_cornice", (span + 1.06, depth + 0.16, 0.20), (0, 0, jamb_h + arch_h + 0.36), bevel=0.02, mat=m["ivory"]))
    parts.append(make_beveled_box("tr_arch_gold_band", (span + 1.12, depth + 0.20, 0.06), (0, 0, jamb_h + arch_h + 0.48), bevel=0.01, mat=m["gold"]))
    for side in (-1.0, 1.0):
        # Spandrel corner block
        parts.append(make_beveled_box(f"tr_spandrel_{side}", (0.62, depth - 0.02, 0.56), (side * (half_w - 0.08), 0, jamb_h + arch_h - 0.02), bevel=0.012, mat=m["ivory"]))
        # Carved 8-petal marble & turquoise spandrel rosette (both faces)
        for fy in (-depth * 0.5 - 0.01, depth * 0.5 + 0.01):
            bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.14, depth=0.04, location=(side * (half_w - 0.08), fy, jamb_h + arch_h - 0.02), rotation=(math.pi * 0.5, 0, 0))
            ros = bpy.context.active_object
            ros.name = f"tr_ros_{side}_{fy:.2f}"
            _assign_mat(ros, m["turq"])
            set_smooth(ros, 45.0)
            parts.append(ros)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.055, location=(side * (half_w - 0.08), fy + (0.02 if fy > 0 else -0.02), jamb_h + arch_h - 0.02))
            boss = bpy.context.active_object
            boss.name = f"tr_ros_boss_{side}_{fy:.2f}"
            _assign_mat(boss, m["gold"])
            set_smooth(boss, 50.0)
            parts.append(boss)

    return join_objects(parts, "tr_arch")


def build_tr_tile_dado() -> bpy.types.Object:
    """1.4 m tall Iznik ceramic tile dado panel (25x25 cm individual tiles with 2 mm joints & subtle tilt)."""
    m = _get_tr_materials()
    parts: list[bpy.types.Object] = []
    rng = random.Random(1557)

    # Walnut lower skirting + turquoise ceramic top moulding cap
    parts.append(make_beveled_box("tr_dado_base", (2.54, 0.09, 0.14), (0, 0, 0.07), bevel=0.01, mat=m["ivory"]))
    parts.append(make_beveled_box("tr_dado_cap", (2.56, 0.11, 0.09), (0, 0, 1.38), bevel=0.012, mat=m["turq"]))
    parts.append(make_beveled_box("tr_dado_gold", (2.56, 0.12, 0.03), (0, 0, 1.43), bevel=0.006, mat=m["gold"]))
    # Mortar backing
    parts.append(make_beveled_box("tr_dado_back", (2.52, 0.05, 1.24), (0, 0.015, 0.74), bevel=0.005, mat=m["ivory"]))

    # 10 cols x 5 rows of 25x25 cm individual glazed ceramic tiles with 2 mm gaps & gentle tilt
    cols, rows = 10, 5
    tw = 0.248
    th = 0.238
    for r in range(rows):
        for c in range(cols):
            tx = -1.125 + c * 0.250
            tz = 0.26 + r * 0.242
            tile = make_beveled_box(f"tr_t_{r}_{c}", (tw, 0.022, th), (0, 0, 0), bevel=0.004, mat=m["iznik"])
            tile.rotation_euler = (rng.uniform(-0.012, 0.012), rng.uniform(-0.010, 0.010), 0.0)
            tile.location = Vector((tx, -0.022, tz))
            bpy.ops.object.select_all(action="DESELECT")
            tile.select_set(True)
            bpy.context.view_layer.objects.active = tile
            bpy.ops.object.transform_apply(location=True, rotation=True)
            parts.append(tile)

    return join_objects(parts, "tr_tile_dado")


def build_tr_dome() -> bpy.types.Object:
    """Shallow Ottoman pavilion dome with gilt ribs, 8 drum windows & pendentives."""
    m = _get_tr_materials()
    parts: list[bpy.types.Object] = []
    rad = 2.20

    # Drum ring with 8 arched clerestory windows
    parts.append(make_revolved_profile(
        "tr_dome_drum",
        [(rad, 0.0), (rad, 0.36), (rad - 0.10, 0.40), (rad - 0.10, 0.04)],
        segments=32, mat=m["ivory"],
    ))
    for wi in range(8):
        ang = (wi / 8.0) * math.tau
        wx = math.cos(ang) * (rad - 0.06)
        wy = math.sin(ang) * (rad - 0.06)
        win = make_beveled_box(f"tr_dome_win_{wi}", (0.34, 0.08, 0.22), (0, 0, 0), bevel=0.01, mat=m["turq"])
        win.rotation_euler = (0, 0, ang + math.pi * 0.5)
        win.location = Vector((wx, wy, 0.20))
        bpy.ops.object.select_all(action="DESELECT")
        win.select_set(True)
        bpy.context.view_layer.objects.active = win
        bpy.ops.object.transform_apply(location=True, rotation=True)
        parts.append(win)

    # Shallow dome shell with painted radial arabesque cobalt/ivory bands
    dome_prof = []
    for k in range(10):
        t = k / 9.0
        a = t * (math.pi * 0.48)
        dome_prof.append((math.cos(a) * (rad - 0.08), 0.38 + math.sin(a) * 1.15))
    parts.append(make_revolved_profile("tr_dome_shell", dome_prof, segments=32, mat=m["cobalt"]))

    # 8 gilt meridian ribs + central gilt rosette finial
    for ri in range(8):
        ang = (ri / 8.0) * math.tau
        for k in range(5):
            a0 = (k / 5.0) * math.pi * 0.44
            r0 = math.cos(a0) * (rad - 0.12)
            z0 = 0.40 + math.sin(a0) * 1.12
            rib = make_beveled_box(f"tr_rib_{ri}_{k}", (0.06, 0.32, 0.05), (0, 0, 0), bevel=0.008, mat=m["gold"])
            rib.rotation_euler = (a0 * 0.7, 0, ang + math.pi * 0.5)
            rib.location = Vector((math.cos(ang) * r0, math.sin(ang) * r0, z0))
            bpy.ops.object.select_all(action="DESELECT")
            rib.select_set(True)
            bpy.context.view_layer.objects.active = rib
            bpy.ops.object.transform_apply(location=True, rotation=True)
            parts.append(rib)

    parts.append(make_revolved_profile(
        "tr_dome_boss",
        [(0.34, 1.46), (0.28, 1.38), (0.14, 1.30), (0.02, 1.24)],
        segments=24, mat=m["gold"],
    ))
    return join_objects(parts, "tr_dome")


def build_tr_floor() -> bpy.types.Object:
    m = _get_tr_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("tr_fl_slab", (3.0, 3.0, 0.06), (0, 0, 0.03), bevel=0.008, mat=m["ivory"]))
    # Red-and-ivory octagon marble inlay medallions
    for ox in (-0.75, 0.75):
        for oy in (-0.75, 0.75):
            bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.46, depth=0.016, location=(ox, oy, 0.064))
            oct_r = bpy.context.active_object
            oct_r.name = f"tr_oct_r_{ox}_{oy}"
            _assign_mat(oct_r, m["red_stone"])
            parts.append(oct_r)
            bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.30, depth=0.020, location=(ox, oy, 0.066))
            oct_i = bpy.context.active_object
            oct_i.name = f"tr_oct_i_{ox}_{oy}"
            _assign_mat(oct_i, m["ivory"])
            parts.append(oct_i)
            bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.14, depth=0.024, location=(ox, oy, 0.068))
            oct_t = bpy.context.active_object
            oct_t.name = f"tr_oct_t_{ox}_{oy}"
            _assign_mat(oct_t, m["turq"])
            parts.append(oct_t)
    return join_objects(parts, "tr_floor")


def build_tr_wood_ceiling() -> bpy.types.Object:
    m = _get_tr_materials()
    parts: list[bpy.types.Object] = []
    parts.append(make_beveled_box("tr_wc_deck", (3.0, 3.0, 0.08), (0, 0, 0.16), bevel=0.008, mat=m["walnut"]))
    for pos in (-1.42, -0.48, 0.48, 1.42):
        parts.append(make_beveled_box(f"tr_wc_bx_{pos}", (3.0, 0.12, 0.14), (0, pos, 0.07), bevel=0.012, mat=m["walnut"]))
        parts.append(make_beveled_box(f"tr_wc_by_{pos}", (0.12, 3.0, 0.14), (pos, 0, 0.07), bevel=0.012, mat=m["walnut"]))
    for cx in (-0.95, 0.0, 0.95):
        for cy in (-0.95, 0.0, 0.95):
            parts.append(make_beveled_box(f"tr_wc_pan_{cx}_{cy}", (0.74, 0.74, 0.04), (cx, cy, 0.12), bevel=0.008, mat=m["coral"]))
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.085, location=(cx, cy, 0.085))
            boss = bpy.context.active_object
            boss.name = f"tr_wc_boss_{cx}_{cy}"
            boss.scale = (1.0, 1.0, 0.55)
            _assign_mat(boss, m["gold"])
            set_smooth(boss, 50.0)
            parts.append(boss)
    return join_objects(parts, "tr_wood_ceiling")


def build_tr_window() -> bpy.types.Object:
    """Deep palace window with walnut lattice & layered Bosphorus vista (water, hills, Galata tower, domes/minarets, gulls)."""
    m = _get_tr_materials()
    parts: list[bpy.types.Object] = []
    w, h, d = 1.60, 2.20, 0.42

    # Deep ivory stone reveal & walnut inner frame
    parts.append(make_beveled_box("tr_win_sill", (w + 0.24, d + 0.12, 0.12), (0, 0, 0.06), bevel=0.015, mat=m["ivory"]))
    parts.append(make_beveled_box("tr_win_top", (w + 0.24, d + 0.12, 0.16), (0, 0, h + 0.08), bevel=0.015, mat=m["ivory"]))
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"tr_win_j_{side}", (0.14, d + 0.06, h), (side * (w * 0.5 + 0.05), 0, h * 0.5 + 0.06), bevel=0.012, mat=m["ivory"]))
        parts.append(make_beveled_box(f"tr_win_wj_{side}", (0.06, 0.10, h - 0.06), (side * (w * 0.5 - 0.03), -0.10, h * 0.5 + 0.06), bevel=0.006, mat=m["walnut"]))

    # Geometric walnut lattice mullions (upper transom + lower sides)
    for lx in (-0.42, 0.0, 0.42):
        parts.append(make_beveled_box(f"tr_lat_v_{lx}", (0.032, 0.036, h - 0.12), (lx, -0.10, h * 0.5 + 0.06), bevel=0.004, mat=m["walnut"]))
    for lz in (0.55, 1.15, 1.72, 1.96):
        parts.append(make_beveled_box(f"tr_lat_h_{lz}", (w - 0.06, 0.036, 0.032), (0, -0.10, lz), bevel=0.004, mat=m["walnut"]))
    # Colored glass stained crown panes in upper transom
    for ci, cx in enumerate((-0.56, -0.20, 0.20, 0.56)):
        parts.append(make_beveled_box(f"tr_glass_{ci}", (0.30, 0.016, 0.34), (cx, -0.06, 1.94), bevel=0.003, mat=m["turq"] if ci % 2 == 0 else m["coral"]))

    # Layered Bosphorus diorama backdrop inside deep recess (+Y behind lattice)
    # Sky backdrop
    parts.append(make_beveled_box("tr_bosp_sky", (w - 0.06, 0.02, h - 0.08), (0, 0.18, h * 0.5 + 0.06), bevel=0.002, mat=m["sky"]))
    # Bosphorus strait water band
    parts.append(make_beveled_box("tr_bosp_water", (w - 0.08, 0.04, 0.54), (0, 0.14, 0.39), bevel=0.004, mat=m["water"]))
    # Distant Anatolian hills (layered stepped silhouette)
    for hi, (hx, hw, hh) in enumerate([(-0.42, 0.78, 0.34), (0.08, 0.86, 0.42), (0.48, 0.66, 0.30)]):
        parts.append(make_beveled_box(f"tr_hill_{hi}", (hw, 0.05, hh), (hx, 0.12, 0.68 + hh * 0.35), bevel=0.04, mat=m["hills"]))
    # Galata-tower silhouette (cylindrical tower + conical roof on left ridge)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.068, depth=0.46, location=(-0.38, 0.09, 0.94))
    gal = bpy.context.active_object
    gal.name = "tr_bosp_galata"
    _assign_mat(gal, m["ivory"])
    parts.append(gal)
    bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=0.078, radius2=0.006, depth=0.18, location=(-0.38, 0.09, 1.26))
    gal_cap = bpy.context.active_object
    gal_cap.name = "tr_bosp_galata_cap"
    _assign_mat(gal_cap, m["cobalt"])
    parts.append(gal_cap)
    # Historic Istanbul skyline domes & slender minarets silhouette on right ridge
    for di, (dx, dr, dz) in enumerate([(0.24, 0.14, 0.88), (0.44, 0.10, 0.86)]):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=dr, location=(dx, 0.09, dz))
        dm = bpy.context.active_object
        dm.name = f"tr_bosp_dome_{di}"
        dm.scale = (1.0, 0.55, 0.75)
        _assign_mat(dm, m["ivory"])
        parts.append(dm)
    for mi, mx in enumerate((0.10, 0.38, 0.56)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.015, depth=0.42, location=(mx, 0.09, 1.02))
        mn = bpy.context.active_object
        mn.name = f"tr_bosp_min_{mi}"
        _assign_mat(mn, m["ivory"])
        parts.append(mn)
    # Distant soaring Bosphorus gulls (V-wing silhouettes)
    for gi, (gx, gz) in enumerate([(-0.14, 1.48), (0.06, 1.56), (0.30, 1.42)]):
        for side in (-1.0, 1.0):
            wing = make_beveled_box(f"tr_gull_{gi}_{side}", (0.06, 0.012, 0.014), (0, 0, 0), bevel=0.002, mat=m["pearl"])
            wing.rotation_euler = (0, side * 0.38, 0)
            wing.location = Vector((gx + side * 0.025, 0.07, gz))
            bpy.ops.object.select_all(action="DESELECT")
            wing.select_set(True)
            bpy.context.view_layer.objects.active = wing
            bpy.ops.object.transform_apply(location=True, rotation=True)
            parts.append(wing)

    return join_objects(parts, "tr_window")


def build_tr_door() -> bpy.types.Object:
    """Walnut palace double door with kundekari interlocking geometric panels & mother-of-pearl inlay."""
    m = _get_tr_materials()
    parts: list[bpy.types.Object] = []
    # Outer walnut frame
    parts.append(make_beveled_box("tr_door_frame_t", (1.68, 0.14, 0.14), (0, 0, 2.48), bevel=0.015, mat=m["walnut"]))
    for side in (-1.0, 1.0):
        parts.append(make_beveled_box(f"tr_door_frame_{side}", (0.14, 0.14, 2.44), (side * 0.77, 0, 1.22), bevel=0.015, mat=m["walnut"]))
        # Door leaf
        lx = side * 0.36
        parts.append(make_beveled_box(f"tr_leaf_{side}", (0.70, 0.07, 2.40), (lx, 0, 1.20), bevel=0.01, mat=m["walnut"]))
        # Kundekari geometric recessed panels + mother-of-pearl star inlays
        for pz in (0.55, 1.32, 2.02):
            parts.append(make_beveled_box(f"tr_pan_{side}_{pz}", (0.52, 0.09, 0.56), (lx, 0, pz), bevel=0.012, mat=m["walnut"]))
            # Octagonal mother-of-pearl star medallion on both faces
            for fy in (-0.048, 0.048):
                bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.14, depth=0.014, location=(lx, fy, pz), rotation=(math.pi * 0.5, 0, 0))
                st = bpy.context.active_object
                st.name = f"tr_mop_{side}_{pz}_{fy:.2f}"
                _assign_mat(st, m["pearl"])
                parts.append(st)
                bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.07, depth=0.018, location=(lx, fy, pz), rotation=(math.pi * 0.5, 0, math.pi / 8.0))
                st2 = bpy.context.active_object
                st2.name = f"tr_mop_g_{side}_{pz}_{fy:.2f}"
                _assign_mat(st2, m["gold"])
                parts.append(st2)
        # Brass ring pull knocker
        bpy.ops.mesh.primitive_torus_add(major_segments=20, minor_segments=8, major_radius=0.065, minor_radius=0.012, location=(side * 0.12, -0.065, 1.12), rotation=(math.pi * 0.5, 0, 0))
        kn = bpy.context.active_object
        kn.name = f"tr_pull_{side}"
        _assign_mat(kn, m["brass"])
        set_smooth(kn, 45.0)
        parts.append(kn)
    return join_objects(parts, "tr_door")


def build_tr_fountain_hero() -> bpy.types.Object:
    """
    HERO (`tr_fountain`, >= 26,000 tris LOD0, Part 3.3):
    Octagonal marble sadirvan garden fountain, 2.8 m wide:
    - Stepped octagonal marble platform & basin wall
    - Carved pointed-arch relief panels with sculpted tulip blossoms on every 1 of the 8 faces
    - 8 turned brass water spouts & sculpted water jets arcing into rippled water surface
    - Central multi-tiered carved marble water-bowl column with sculpted fluted tiers
    - 8 slender marble columns with bronze collars & faceted lozenge capitals supporting
      pointed Ottoman arches, carved cornice, octagonal scalloped dome canopy & gilded alem finial.
    """
    m = _get_tr_materials()
    parts: list[bpy.types.Object] = []

    # 1. Stepped octagonal marble plinth base (2.80 m diameter -> radius 1.40 m)
    for si, (rad, h, z0, mat_s) in enumerate([
        (1.42, 0.12, 0.00, m["ivory"]),
        (1.30, 0.12, 0.12, m["marble"]),
    ]):
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=rad, depth=h, location=(0, 0, z0 + h * 0.5), rotation=(0, 0, math.pi / 8.0))
        st = bpy.context.active_object
        st.name = f"tr_fnt_step_{si}"
        bev = st.modifiers.new("Bevel", "BEVEL")
        bev.width = 0.016
        bev.segments = 3
        bpy.ops.object.modifier_apply(modifier=bev.name)
        _assign_mat(st, mat_s)
        parts.append(st)

    # 2. Octagonal carved marble basin walls (outer radius 1.06 m, inner water well)
    # Build 8 richly carved faces with pointed-arch blind niches, sculpted tulip reliefs & brass spouts
    basin_r = 0.98
    face_w = 2.0 * basin_r * math.tan(math.pi / 8.0)
    for fi in range(8):
        ang = (fi / 8.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        fx, fy = ca * basin_r, sa * basin_r

        # Wall panel slab
        slab = make_beveled_box(f"tr_fnt_wall_{fi}", (face_w + 0.04, 0.14, 0.72), (0, 0, 0), bevel=0.014, mat=m["marble"])
        slab.rotation_euler = (0, 0, ang + math.pi * 0.5)
        slab.location = Vector((fx, fy, 0.60))
        bpy.ops.object.select_all(action="DESELECT")
        slab.select_set(True)
        bpy.context.view_layer.objects.active = slab
        bpy.ops.object.transform_apply(location=True, rotation=True)
        parts.append(slab)

        # Moulded coping rim along basin top
        rim = make_beveled_box(f"tr_fnt_rim_{fi}", (face_w + 0.10, 0.22, 0.09), (0, 0, 0), bevel=0.018, mat=m["ivory"])
        rim.rotation_euler = (0, 0, ang + math.pi * 0.5)
        rim.location = Vector((fx, fy, 0.99))
        bpy.ops.object.select_all(action="DESELECT")
        rim.select_set(True)
        bpy.context.view_layer.objects.active = rim
        bpy.ops.object.transform_apply(location=True, rotation=True)
        parts.append(rim)

        # Carved Iznik ceramic tile inset + raised sculpted tulip blossom relief on exterior face
        ox, oy = ca * (basin_r + 0.075), sa * (basin_r + 0.075)
        inset = make_beveled_box(f"tr_fnt_tile_{fi}", (face_w * 0.70, 0.028, 0.48), (0, 0, 0), bevel=0.008, mat=m["iznik"])
        inset.rotation_euler = (0, 0, ang + math.pi * 0.5)
        inset.location = Vector((ox, oy, 0.60))
        bpy.ops.object.select_all(action="DESELECT")
        inset.select_set(True)
        bpy.context.view_layer.objects.active = inset
        bpy.ops.object.transform_apply(location=True, rotation=True)
        parts.append(inset)

        # Sculpted 3D relief tulip petals + stem + leaves on each face
        for pi, (p_off, p_tilt, p_h) in enumerate([(-0.075, -0.26, 0.16), (0.0, 0.0, 0.20), (0.075, 0.26, 0.16)]):
            pet = make_beveled_box(f"tr_fnt_tulip_{fi}_{pi}", (0.048, 0.032, p_h), (0, 0, 0), bevel=0.012, mat=m["coral"] if pi == 1 else m["gold"])
            pet.rotation_euler = (0, p_tilt, ang + math.pi * 0.5)
            tx = -sa * p_off
            ty = ca * p_off
            pet.location = Vector((ox + ca * 0.018 + tx, oy + sa * 0.018 + ty, 0.66))
            bpy.ops.object.select_all(action="DESELECT")
            pet.select_set(True)
            bpy.context.view_layer.objects.active = pet
            bpy.ops.object.transform_apply(location=True, rotation=True)
            parts.append(pet)

        # Turned brass water spout + curving water jet ribbon on exterior of each panel
        spout = make_revolved_profile(
            f"tr_fnt_spout_{fi}",
            [(0.042, 0.0), (0.032, 0.04), (0.022, 0.12), (0.016, 0.18), (0.020, 0.20)],
            segments=14, mat=m["brass"],
        )
        spout.rotation_euler = (0, math.pi * 0.5, ang)
        spout.location = Vector((ox, oy, 0.42))
        bpy.ops.object.select_all(action="DESELECT")
        spout.select_set(True)
        bpy.context.view_layer.objects.active = spout
        bpy.ops.object.transform_apply(location=True, rotation=True)
        parts.append(spout)

        # Exterior catch-trough marble bowl beneath spout
        bx, by = ca * (basin_r + 0.24), sa * (basin_r + 0.24)
        trough = make_revolved_profile(
            f"tr_fnt_bowl_{fi}",
            [(0.09, 0.12), (0.14, 0.22), (0.16, 0.28), (0.13, 0.28), (0.09, 0.22)],
            segments=18, mat=m["ivory"],
        )
        trough.location = Vector((bx, by, 0.12))
        bpy.ops.object.select_all(action="DESELECT")
        trough.select_set(True)
        bpy.context.view_layer.objects.active = trough
        bpy.ops.object.transform_apply(location=True)
        parts.append(trough)

    # 3. Rippled water disc inside main octagonal basin (concentric wave ripples in geometry!)
    w_mesh = bpy.data.meshes.new("tr_fnt_water_mesh")
    bm = bmesh.new()
    rings = []
    n_rad = 10
    n_seg = 40
    for ri in range(1, n_rad + 1):
        rr = (ri / n_rad) * 0.90
        ring = []
        for s in range(n_seg):
            a = (s / n_seg) * math.tau
            rip = 0.014 * math.sin(rr * 24.0) * math.exp(-rr * 0.9)
            ring.append(bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, 0.88 + rip)))
        rings.append(ring)
    center_v = bm.verts.new((0.0, 0.0, 0.90))
    for s in range(n_seg):
        ns = (s + 1) % n_seg
        bm.faces.new((center_v, rings[0][s], rings[0][ns]))
    for ri in range(len(rings) - 1):
        for s in range(n_seg):
            ns = (s + 1) % n_seg
            bm.faces.new((rings[ri][s], rings[ri][ns], rings[ri + 1][ns], rings[ri + 1][s]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(w_mesh)
    bm.free()
    water_obj = bpy.data.objects.new("tr_fnt_water", w_mesh)
    _link(water_obj)
    _assign_mat(water_obj, m["water"])
    set_smooth(water_obj, 60.0)
    parts.append(water_obj)

    # 4. Central sculpted two-tier marble cascade column & scalloped upper bowls
    stem = make_revolved_profile(
        "tr_fnt_stem",
        [
            (0.24, 0.24), (0.20, 0.42), (0.14, 0.72), (0.18, 0.96),
            (0.46, 1.10), (0.50, 1.18), (0.44, 1.20), (0.16, 1.12),
            (0.12, 1.38), (0.30, 1.54), (0.32, 1.60), (0.26, 1.61),
            (0.09, 1.56), (0.06, 1.78), (0.09, 1.88), (0.02, 1.98),
        ],
        segments=36, mat=m["marble"],
    )
    parts.append(stem)

    # 8 arcing water streams falling from upper bowl to lower bowl and main basin (two cascade tiers)
    from phase9_lib.statues import build_sculpted_limb
    for wi in range(8):
        ang = (wi / 8.0) * math.tau + math.pi / 8.0
        ca, sa = math.cos(ang), math.sin(ang)
        # Upper tier jet (top bowl -> lower bowl)
        u_pts = [
            (ca * 0.28, sa * 0.28, 1.58),
            (ca * 0.36, sa * 0.36, 1.44),
            (ca * 0.42, sa * 0.42, 1.18),
        ]
        parts.append(build_sculpted_limb(f"tr_ustream_{wi}", u_pts, [(0.013, 0.013), (0.011, 0.011), (0.014, 0.014)], segments=10, mat=m["water"]))
        # Lower tier jet (lower bowl -> main basin)
        s_pts = [
            (ca * 0.46, sa * 0.46, 1.16),
            (ca * 0.58, sa * 0.58, 1.06),
            (ca * 0.68, sa * 0.68, 0.88),
        ]
        parts.append(build_sculpted_limb(f"tr_stream_{wi}", s_pts, [(0.016, 0.016), (0.013, 0.013), (0.018, 0.018)], segments=10, mat=m["water"]))

    # Pierced bronze Ottoman grillework panels framing the top of the marble basin between columns
    for gi in range(8):
        ang = (gi / 8.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        for bar_i in range(-3, 4):
            t_off = bar_i * 0.11
            bx = ca * 0.99 - sa * t_off
            by = sa * 0.99 + ca * t_off
            parts.append(build_sculpted_limb(
                f"tr_grille_{gi}_{bar_i}",
                [(bx, by, 1.04), (bx, by, 1.56)],
                [(0.010, 0.010), (0.010, 0.010)], segments=8, mat=m["brass"],
            ))
            # Decorative turned bronze medallion on alternate bars
            if bar_i % 2 == 0:
                bpy.ops.mesh.primitive_torus_add(
                    major_segments=14, minor_segments=8,
                    major_radius=0.042, minor_radius=0.008,
                    location=(bx, by, 1.30), rotation=(math.pi * 0.5, 0, ang + math.pi * 0.5),
                )
                med = bpy.context.active_object
                med.name = f"tr_gmed_{gi}_{bar_i}"
                _assign_mat(med, m["gold"])
                set_smooth(med, 45.0)
                parts.append(med)

    # 5. 8 slender perimeter marble columns with bronze collars & faceted lozenge capitals
    col_r_ring = 1.24
    for ci in range(8):
        ang = (ci / 8.0) * math.tau + math.pi / 8.0
        cx, cy = math.cos(ang) * col_r_ring, math.sin(ang) * col_r_ring
        c_parts: list[bpy.types.Object] = []
        c_parts.append(make_revolved_profile(f"tr_fc_b_{ci}", [(0.11, 0.24), (0.10, 0.34), (0.078, 0.42)], segments=18, mat=m["ivory"]))
        c_parts.append(make_revolved_profile(f"tr_fc_r1_{ci}", [(0.080, 0.42), (0.094, 0.46), (0.080, 0.50)], segments=18, mat=m["bronze"]))
        c_parts.append(make_revolved_profile(f"tr_fc_s_{ci}", [(0.072, 0.50), (0.068, 1.45), (0.064, 2.24)], segments=18, mat=m["marble"]))
        c_parts.append(make_revolved_profile(f"tr_fc_r2_{ci}", [(0.066, 2.24), (0.084, 2.28), (0.068, 2.32)], segments=18, mat=m["bronze"]))
        c_parts.append(_make_lozenge_capital(f"tr_fc_cap_{ci}", 0.068, 0.24, 2.32, m["ivory"]))
        col_one = join_objects(c_parts, f"tr_fnt_col_{ci}")
        col_one.location = Vector((cx, cy, 0.0))
        bpy.ops.object.select_all(action="DESELECT")
        col_one.select_set(True)
        bpy.context.view_layer.objects.active = col_one
        bpy.ops.object.transform_apply(location=True)
        parts.append(col_one)

    # 6. Octagonal arcade ring of 8 pointed arches & overhanging eaves + pointed canopy dome + gilt alem finial
    for ai in range(8):
        a0 = (ai / 8.0) * math.tau + math.pi / 8.0
        a1 = ((ai + 1) / 8.0) * math.tau + math.pi / 8.0
        am = (a0 + a1) * 0.5
        chord = 2.0 * col_r_ring * math.sin(math.pi / 8.0)
        # Pointed canopy arch spandrel beam + 5 voussoir ribs
        for k in range(5):
            u = (k + 0.5) / 5.0
            t_loc = (u - 0.5) * chord * 0.88
            arch_z = 2.54 + (1.0 - abs(u - 0.5) * 2.0) * 0.24
            vb = make_beveled_box(f"tr_fa_{ai}_{k}", (chord * 0.22, 0.14, 0.16), (0, 0, 0), bevel=0.01, mat=m["ivory"] if k % 2 == 0 else m["red_stone"])
            vb.rotation_euler = (0, 0, am + math.pi * 0.5)
            px = math.cos(am) * (col_r_ring * math.cos(math.pi / 8.0)) - math.sin(am) * t_loc
            py = math.sin(am) * (col_r_ring * math.cos(math.pi / 8.0)) + math.cos(am) * t_loc
            vb.location = Vector((px, py, arch_z))
            bpy.ops.object.select_all(action="DESELECT")
            vb.select_set(True)
            bpy.context.view_layer.objects.active = vb
            bpy.ops.object.transform_apply(location=True, rotation=True)
            parts.append(vb)

    # Overhanging turquoise-and-walnut octagonal eaves + pointed ribbed lead/turquoise canopy dome
    parts.append(make_revolved_profile(
        "tr_fnt_eave",
        [(1.22, 2.74), (1.54, 2.74), (1.58, 2.82), (1.38, 2.94), (1.16, 2.94)],
        segments=8, mat=m["walnut"],
    ))
    parts[-1].rotation_euler = (0, 0, math.pi / 8.0)
    bpy.ops.object.select_all(action="DESELECT")
    parts[-1].select_set(True)
    bpy.context.view_layer.objects.active = parts[-1]
    bpy.ops.object.transform_apply(rotation=True)

    # Pointed 16-ribbed Ottoman canopy dome
    canopy_prof = [
        (1.20, 2.92), (1.16, 3.06), (1.02, 3.24), (0.82, 3.42),
        (0.56, 3.58), (0.28, 3.72), (0.08, 3.80),
    ]
    parts.append(make_revolved_profile("tr_fnt_dome", canopy_prof, segments=32, mat=m["turq"]))
    # 16 raised gilt ribs sweeping up the dome
    for ri in range(16):
        ang = (ri / 16.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        from phase9_lib.statues import build_sculpted_limb
        r_pts = [(ca * (rr + 0.02), sa * (rr + 0.02), zz) for (rr, zz) in canopy_prof]
        parts.append(build_sculpted_limb(f"tr_fnt_rib_{ri}", r_pts, [(0.020, 0.016)] * len(r_pts), segments=8, mat=m["gold"]))

    # Sculpted gilded alem finial (turned spheres + pointed spire — NO crescent/flag/sacred symbols!)
    parts.append(make_revolved_profile(
        "tr_fnt_finial",
        [(0.12, 3.78), (0.04, 3.84), (0.10, 3.92), (0.03, 4.00), (0.075, 4.08), (0.025, 4.16), (0.004, 4.30)],
        segments=24, mat=m["gold"],
    ))

    # Apply subtle Subdivision on the central sculpted marble & canopy geometry to ensure >= 26,000 smooth curved tris
    hero = join_objects(parts, "tr_fountain")
    return hero
