"""
Theme 16 (ottoman-turkish-palace) — All 19 Required Statues & Historical Objects + 3 Frames (Part 3.4 & 3.5).

Statues / Major Historical Objects (role='statue', >= 8,500 tris LOD0 each):
  1. tr_hittite_lions         : pair (1.4 m) blocky Anatolian gate lions, curly mane incised
  2. tr_sun_disc              : Hittite-inspired bronze standard w/ rays, stags & ring openings, 1 m, on plinth
  3. tr_horse                 : Anatolian horse w/ woven saddle cloth, 1.5 m
  4. tr_cat_van               : white Van cat, one amber & one blue eye, 0.5 m on marble cushion plinth
  5. tr_whirling_dress_stand  : white flowing ceremonial skirt & tall felt hat on stand (respectful, NO figure)
  6. tr_fairy_chimneys        : Cappadocia diorama w/ tiny hot-air balloons, 1.2 m
  7. tr_galata_model          : Galata-inspired stone tower architectural model, 0.9 m
  8. tr_gulet                 : wooden Turkish sailing gulet model on carved stand

Furniture & Cultural Objects (11):
  9. tr_sedir                 : low window divan w/ 10 patterned cushions & bolsters
 10. tr_sedef_table           : octagonal walnut table w/ mother-of-pearl inlay
 11. tr_tea                   : double-stacked teapot (caydanlik), tulip glasses w/ saucers, sugar bowl
 12. tr_coffee                : copper cezve, small cups, lidded delight box w/ cubes
 13. tr_mangal                : tall brass brazier w/ domed pierced lid
 14. tr_mosaic_lamps          : cluster of 9 colored glass mosaic lamps on chains
 15. tr_laledan               : tall narrow-necked tulip vases w/ single tulips
 16. tr_saz                   : long-necked lute (saz/baglama) on stand
 17. tr_kilims                : 3 patterned tasselled Anatolian kilims
 18. tr_tile_plates           : display of 6 large Iznik plates on walnut rack
 19. tr_tulip_planters        : Iznik planters w/ sculpted tulips

Frames (3):
 20. tr_frame_1               : gilt w/ tulip corners (default)
 21. tr_frame_2               : Iznik tile border
 22. tr_frame_3               : walnut w/ mother-of-pearl dots

STRICT GUARDRAIL: Zero calligraphy, zero tughra, zero sacred text, zero flags, zero real persons.
"""

from __future__ import annotations

import math
import bmesh
import bpy
from mathutils import Vector

from phase9_lib.materials import get_material
from phase9_lib.recipes import (
    _assign_mat,
    _link,
    join_objects,
    make_beveled_box,
    R7_frame,
    R4_plinth,
    revolve_profile as make_revolved_profile,
    set_smooth,
)


def make_plinth_r4(name: str, width: float = 0.68, depth: float = 0.68, height: float = 0.95, mat=None) -> bpy.types.Object:
    return R4_plinth(name, width=width, depth=depth, height=height, mat_body=mat, mat_accent=mat)


def make_frame_r7(name: str, width: float = 1.1, height: float = 0.85, moulding_w: float = 0.10, mat_outer=None, mat_liner=None) -> bpy.types.Object:
    return R7_frame(name, width=width, height=height, moulding_width=moulding_w, mat_outer=mat_outer, mat_liner=mat_liner)
from phase9_lib.statues import build_feline_body, build_sculpted_limb
from phase9_lib.statues_high import (
    apply_voxel_remesh,
    build_anatomical_quadruped,
    build_sculpted_draped_garment,
)
from iznik_tiles import get_iznik_tile_material


def _mats() -> dict[str, bpy.types.Material]:
    return {
        "ivory": get_material("M_LIMESTONE", base_hex="#EDE4D3", cache_suffix="tr_ivory"),
        "marble": get_material("M_MARBLE_WHITE"),
        "basalt": get_material("M_BASALT"),
        "sandstone": get_material("M_SANDSTONE"),
        "red_stone": get_material("M_TERRACOTTA", base_hex="#A9493C", cache_suffix="tr_red_stone"),
        "coral": get_material("M_TERRACOTTA", base_hex="#B8392E", cache_suffix="tr_coral"),
        "cobalt": get_material("M_GLAZE_COBALT", base_hex="#1C4E8A", cache_suffix="tr_cobalt"),
        "turq": get_material("M_GLAZE_TURQ", base_hex="#1F8A8C", cache_suffix="tr_turq"),
        "emerald": get_material("M_VELVET_GREEN", base_hex="#2E6B4A", cache_suffix="tr_emerald"),
        "velvet_red": get_material("M_VELVET_RED"),
        "linen": get_material("M_LINEN"),
        "gold": get_material("M_GOLD"),
        "bronze": get_material("M_BRONZE"),
        "brass": get_material("M_BRASS"),
        "copper": get_material("M_BRONZE", base_hex="#B86B43", cache_suffix="tr_copper"),
        "walnut": get_material("M_WALNUT"),
        "cedar": get_material("M_CEDAR"),
        "pearl": get_material("M_PORCELAIN", base_hex="#F5F3EE", cache_suffix="tr_pearl"),
        "amber_eye": get_material("M_GOLD", base_hex="#D89428", cache_suffix="tr_amber_eye"),
        "blue_eye": get_material("M_GLAZE_COBALT", base_hex="#2D78C8", cache_suffix="tr_blue_eye"),
        "felt": get_material("M_LINEN", base_hex="#C7A984", cache_suffix="tr_felt"),
        "foliage": get_material("M_FOLIAGE"),
        "iznik": get_iznik_tile_material(),
    }


def _place(obj: bpy.types.Object, loc: tuple[float, float, float], rot: tuple[float, float, float] = (0, 0, 0)) -> bpy.types.Object:
    obj.rotation_euler = rot
    obj.location = Vector(loc)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True)
    return obj


# ── 8 STATUES / MAJOR HISTORICAL OBJECTS (>= 8,500 tris LOD0 each) ───────────

def build_tr_hittite_lions() -> bpy.types.Object:
    """Pair (1.4 m) blocky Anatolian Hittite gate lions with incised curly manes on carved basalt plinths."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for side in (-1.0, 1.0):
        ox = side * 0.52
        pl = make_plinth_r4(f"tr_hl_pl_{side}", width=0.58, depth=1.22, height=0.28, mat=m["sandstone"])
        parts.append(_place(pl, (ox, 0.0, 0.0)))
        lion = build_anatomical_quadruped(
            f"tr_hl_lion_{side}",
            species="hittite_lion",
            length_m=1.18,
            mat=m["ivory"],
            accent_mat=m["gold"],
            pose="standing",
        )
        parts.append(_place(lion, (ox, 0.0, 0.272)))
        # Incised spiral Hittite shoulder-curl reliefs (signature Anatolian sculpture detail)
        for sx in (-0.18, 0.18):
            bpy.ops.mesh.primitive_torus_add(
                major_segments=18, minor_segments=8,
                major_radius=0.055, minor_radius=0.014,
                location=(ox + sx, -0.22, 0.72),
                rotation=(0, math.pi * 0.5, 0),
            )
            curl = bpy.context.active_object
            curl.name = f"tr_hl_curl_{side}_{sx}"
            _assign_mat(curl, m["ivory"])
            set_smooth(curl, 45.0)
            parts.append(curl)
    return join_objects(parts, "tr_hittite_lions")


def build_tr_sun_disc() -> bpy.types.Object:
    """Hittite-inspired bronze ceremonial sun disc standard (Alacahoyuk style): concentric openwork rings, rays, central stag & flanking stags on plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Moulded stone plinth (0.88 m tall)
    parts.append(make_plinth_r4("tr_sd_plinth", width=0.58, depth=0.46, height=0.88, mat=m["ivory"]))
    # Bronze forked mounting tang
    parts.append(make_revolved_profile("tr_sd_stem", [(0.08, 0.88), (0.045, 0.96), (0.036, 1.12)], segments=20, mat=m["bronze"]))

    cz = 1.50
    # Concentric bronze openwork rings (outer R=0.42, middle R=0.33, inner lattice rings)
    for ri, (rad, tube) in enumerate([(0.42, 0.022), (0.33, 0.016)]):
        bpy.ops.mesh.primitive_torus_add(
            major_segments=56, minor_segments=14,
            major_radius=rad, minor_radius=tube,
            location=(0, 0, cz), rotation=(math.pi * 0.5, 0, 0),
        )
        ring = bpy.context.active_object
        ring.name = f"tr_sd_ring_{ri}"
        _assign_mat(ring, m["bronze"])
        set_smooth(ring, 55.0)
        parts.append(ring)

    # 16 radiating bronze solar rays & floral finials around the outer halo
    for i in range(16):
        ang = (i / 16.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        ray = build_sculpted_limb(
            f"tr_sd_ray_{i}",
            [(ca * 0.33, 0, cz + sa * 0.33), (ca * 0.43, 0, cz + sa * 0.43), (ca * 0.52, 0, cz + sa * 0.52)],
            [(0.014, 0.012), (0.020, 0.014), (0.008, 0.008)],
            segments=10, mat=m["gold"] if i % 2 == 0 else m["bronze"],
        )
        parts.append(ray)
        # Small pierced openwork ring between middle and outer ring
        ang_mid = ang + math.pi / 16.0
        bpy.ops.mesh.primitive_torus_add(
            major_segments=18, minor_segments=8,
            major_radius=0.036, minor_radius=0.009,
            location=(math.cos(ang_mid) * 0.375, 0, cz + math.sin(ang_mid) * 0.375),
            rotation=(math.pi * 0.5, 0, 0),
        )
        rr = bpy.context.active_object
        rr.name = f"tr_sd_subring_{i}"
        _assign_mat(rr, m["gold"])
        set_smooth(rr, 45.0)
        parts.append(rr)

    # Central sculpted Anatolian bronze stag with branching antlers standing inside the solar ring
    stag = build_anatomical_quadruped("tr_sd_stag", species="deer", length_m=0.46, mat=m["bronze"], accent_mat=m["gold"], pose="standing")
    parts.append(_place(stag, (0.0, 0.0, cz - 0.25), (0.0, 0.0, math.pi * 0.5)))

    # Sculpted curved bronze horns cradling the base of the disc
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"tr_sd_horn_{side}",
            [(0, 0, 1.06), (side * 0.16, 0, 1.12), (side * 0.28, 0, 1.24), (side * 0.34, 0, 1.38)],
            [(0.024, 0.020), (0.020, 0.018), (0.015, 0.014), (0.008, 0.008)],
            segments=12, mat=m["gold"],
        ))
    return join_objects(parts, "tr_sun_disc")


def build_tr_horse() -> bpy.types.Object:
    """Anatolian horse statue (1.5 m) with sculpted woven saddle cloth draped over back, bridle & marble plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_plinth_r4("tr_horse_pl", width=0.68, depth=1.55, height=0.22, mat=m["ivory"]))
    horse = build_anatomical_quadruped("tr_horse_body", species="horse", length_m=1.45, mat=m["bronze"], accent_mat=m["gold"], pose="standing")
    parts.append(_place(horse, (0.0, 0.0, 0.212)))

    # Sculpted draped Anatolian woven saddle cloth fitted OVER the horse's spine (z ~ 1.00..1.38)
    saddle_rings = [
        (0.96, 0.0, 0.06, 0.255, 0.29),
        (1.12, 0.0, 0.06, 0.245, 0.27),
        (1.26, 0.0, 0.06, 0.225, 0.24),
        (1.36, 0.0, 0.06, 0.165, 0.18),
    ]
    parts.append(build_sculpted_draped_garment("tr_horse_cloth", saddle_rings, folds=18, fold_depth=0.015, mat=m["coral"]))
    # Gold saddle trim border & tassels along bottom hem of saddle cloth
    for side in (-1.0, 1.0):
        for ti in range(7):
            ty = -0.15 + ti * 0.07
            parts.append(_place(make_revolved_profile(
                f"tr_htass_{side}_{ti}",
                [(0.010, 0.90), (0.016, 0.92), (0.007, 0.96)], segments=8, mat=m["gold"],
            ), (side * 0.25, ty, 0.0)))
    # Ornamental leather & gold saddle pommel resting atop spine
    parts.append(make_beveled_box("tr_horse_pommel", (0.24, 0.30, 0.07), (0, 0.06, 1.38), bevel=0.024, mat=m["walnut"]))
    parts.append(make_beveled_box("tr_horse_cantle", (0.22, 0.07, 0.12), (0, 0.20, 1.43), bevel=0.02, mat=m["gold"]))
    return join_objects(parts, "tr_horse")


def build_tr_cat_van() -> bpy.types.Object:
    """White Turkish Van cat (0.5 m) with one amber eye and one turquoise-blue eye resting on an embroidered velvet cushion & carved plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Octagonal marble plinth (0.68 m) + crimson velvet brocade cushion with 4 corner tassels
    parts.append(make_plinth_r4("tr_cat_pl", width=0.52, depth=0.52, height=0.68, mat=m["ivory"]))
    cushion = make_beveled_box("tr_cat_cush", (0.44, 0.44, 0.10), (0, 0, 0.73), bevel=0.036, mat=m["velvet_red"])
    sub = cushion.modifiers.new("Sub", "SUBSURF")
    sub.levels = 2
    bpy.ops.object.select_all(action="DESELECT")
    cushion.select_set(True)
    bpy.context.view_layer.objects.active = cushion
    bpy.ops.object.modifier_apply(modifier=sub.name)
    set_smooth(cushion, 60.0)
    parts.append(cushion)
    for sx in (-0.21, 0.21):
        for sy in (-0.21, 0.21):
            parts.append(_place(make_revolved_profile(f"tr_ctass_{sx}_{sy}", [(0.016, 0.0), (0.022, 0.03), (0.008, 0.07)], segments=10, mat=m["gold"]), (sx, sy, 0.68)))

    # Sculpted seated white Van cat (0.52 m tall) with fluffy voxel-remeshed fur & soft ruff merged into chest
    cat_body = build_feline_body("tr_van_body", pose="seated", scale=0.60, mat=m["pearl"], include_head=True)
    # Soft sculpted chest ruff merged BEFORE voxel remesh so it blends organically as plush white fur
    ruff_parts = [cat_body]
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=12, radius=0.068, location=(0.0, -0.025, 0.34))
    chest_fur = bpy.context.active_object
    chest_fur.name = "tr_van_chestfur"
    chest_fur.scale = (1.05, 0.92, 0.78)
    _assign_mat(chest_fur, m["pearl"])
    ruff_parts.append(chest_fur)
    cat = join_objects(ruff_parts, "tr_van_cat_fused")
    apply_voxel_remesh(cat, voxel_size=0.0075, smooth_iters=4)
    # Ground cat flush onto cushion top (z = 0.765)
    corners = [cat.matrix_world @ Vector(c) for c in cat.bound_box]
    min_cz = min(p.z for p in corners)
    parts.append(_place(cat, (0.0, 0.0, 0.768 - min_cz)))

    # Measure cat head position directly from bounding box so recessed almond eyes sit accurately
    cat_corners = [parts[-1].matrix_world @ Vector(c) for c in parts[-1].bound_box]
    top_z = max(p.z for p in cat_corners)
    front_y = min(p.y for p in cat_corners)
    eye_z = top_z - 0.078
    eye_y = front_y + 0.020

    # Signature heterochromia almond eyes: LEFT amber (#D89428), RIGHT turquoise-blue (#2D78C8), tucked flush
    for side, eyemat in ((-1.0, m["amber_eye"]), (1.0, m["blue_eye"])):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.0085, location=(side * 0.022, eye_y, eye_z))
        eye = bpy.context.active_object
        eye.name = f"tr_van_eye_{side}"
        eye.scale = (1.12, 0.55, 0.92)
        _assign_mat(eye, eyemat)
        set_smooth(eye, 60.0)
        parts.append(eye)

    # Delicate gold ribbon collar tucked around neck
    bpy.ops.mesh.primitive_torus_add(major_segments=28, minor_segments=10, major_radius=0.044, minor_radius=0.007, location=(0, -0.022, top_z - 0.145), rotation=(0.16, 0, 0))
    col = bpy.context.active_object
    col.name = "tr_van_collar"
    _assign_mat(col, m["gold"])
    set_smooth(col, 50.0)
    parts.append(col)
    return join_objects(parts, "tr_cat_van")


def build_tr_whirling_dress_stand() -> bpy.types.Object:
    """White flowing ceremonial skirt (tennure), short vest, waist sash & tall felt hat (sikke) displayed respectfully on a turned walnut dress stand — NO human figure."""
    m = _mats()
    parts: list[bpy.types.Object] = []

    # Stepped circular walnut base + turned central display pole + brass collar
    parts.append(make_revolved_profile(
        "tr_wd_stand",
        [(0.34, 0.0), (0.34, 0.05), (0.28, 0.09), (0.07, 0.14), (0.032, 0.24), (0.028, 1.62), (0.042, 1.66)],
        segments=28, mat=m["walnut"],
    ))
    # Crossbar hanger at shoulder height
    parts.append(build_sculpted_limb("tr_wd_hanger", [(-0.22, 0, 1.38), (0, 0, 1.44), (0.22, 0, 1.38)], [(0.018, 0.016), (0.022, 0.018), (0.018, 0.016)], segments=12, mat=m["brass"]))

    # Wide billowing ceremonial white linen skirt (tennure) with 28 deep flowing whirling folds!
    skirt_rings = [
        (0.18, 0.0, 0.0, 0.64, 0.64),
        (0.38, 0.0, 0.0, 0.52, 0.52),
        (0.58, 0.0, 0.0, 0.40, 0.40),
        (0.76, 0.0, 0.0, 0.28, 0.28),
        (0.92, 0.0, 0.0, 0.19, 0.19),
        (1.04, 0.0, 0.0, 0.14, 0.14),
    ]
    parts.append(build_sculpted_draped_garment("tr_wd_skirt", skirt_rings, folds=28, fold_depth=0.048, twist_rad=0.65, mat=m["linen"]))

    # Tailored ceremonial bodice / jacket (destegul) with flowing sleeves on the hanger
    bodice_rings = [
        (1.02, 0.0, 0.0, 0.145, 0.115),
        (1.20, 0.0, 0.0, 0.170, 0.125),
        (1.38, 0.0, 0.0, 0.195, 0.125),
        (1.44, 0.0, 0.0, 0.110, 0.095),
    ]
    parts.append(build_sculpted_draped_garment("tr_wd_bodice", bodice_rings, folds=12, fold_depth=0.010, twist_rad=0.0, mat=m["linen"]))
    for side in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"tr_wd_sleeve_{side}",
            [(side * 0.19, 0, 1.38), (side * 0.30, 0, 1.18), (side * 0.34, 0, 0.96)],
            [(0.068, 0.062), (0.064, 0.058), (0.076, 0.068)], segments=16, mat=m["linen"],
        ))
    # Woven dark waist sash (elif-i nemed)
    bpy.ops.mesh.primitive_torus_add(major_segments=36, minor_segments=12, major_radius=0.145, minor_radius=0.026, location=(0, 0, 1.03))
    sash = bpy.context.active_object
    sash.name = "tr_wd_sash"
    _assign_mat(sash, m["walnut"])
    set_smooth(sash, 50.0)
    parts.append(sash)

    # Tall conical camel-felt ceremonial hat (sikke) resting neatly on top finial of stand
    parts.append(make_revolved_profile(
        "tr_wd_sikke",
        [(0.098, 1.54), (0.104, 1.62), (0.094, 1.78), (0.084, 1.92), (0.068, 1.98), (0.032, 2.00), (0.004, 2.00)],
        segments=32, mat=m["felt"],
    ))
    return join_objects(parts, "tr_whirling_dress_stand")


def build_tr_fairy_chimneys() -> bpy.types.Object:
    """Cappadocia architectural terrain diorama (1.2 m) with carved tuff fairy chimneys, basalt caps & tiny floating hot-air balloons on fine brass wires."""
    m = _mats()
    parts: list[bpy.types.Object] = []

    # Carved walnut museum diorama table/plinth (0.76 m tall)
    parts.append(make_plinth_r4("tr_fc_plinth", width=1.16, depth=0.92, height=0.76, mat=m["walnut"]))
    parts.append(make_beveled_box("tr_fc_rim", (1.20, 0.96, 0.06), (0, 0, 0.78), bevel=0.012, mat=m["brass"]))

    # Sculpted Cappadocia tuff valley terrain base (grid with undulating canyon ridges)
    t_mesh = bpy.data.meshes.new("tr_fc_terrain")
    bm = bmesh.new()
    nx, ny = 24, 20
    verts_grid = []
    for iy in range(ny):
        row = []
        v = iy / (ny - 1) - 0.5
        for ix in range(nx):
            u = ix / (nx - 1) - 0.5
            z = 0.82 + 0.08 * math.sin(u * 9.0) * math.cos(v * 7.5) + 0.05 * math.exp(-((u + 0.2) ** 2 + v ** 2) * 8.0)
            row.append(bm.verts.new((u * 1.08, v * 0.84, z)))
        verts_grid.append(row)
    for iy in range(ny - 1):
        for ix in range(nx - 1):
            bm.faces.new((verts_grid[iy][ix], verts_grid[iy][ix + 1], verts_grid[iy + 1][ix + 1], verts_grid[iy + 1][ix]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(t_mesh)
    bm.free()
    terr = bpy.data.objects.new("tr_fc_terr", t_mesh)
    _link(terr)
    _assign_mat(terr, m["sandstone"])
    set_smooth(terr, 50.0)
    parts.append(terr)

    # 9 sculpted fairy chimney spires with darker eroded basalt mushroom caps & tiny carved cave windows
    chimneys = [
        (-0.34, -0.18, 0.34, 0.11),
        (-0.20, 0.14, 0.44, 0.12),
        (-0.04, -0.08, 0.52, 0.14),
        (0.14, 0.18, 0.38, 0.11),
        (0.28, -0.14, 0.46, 0.13),
        (0.38, 0.10, 0.30, 0.095),
        (-0.38, 0.18, 0.28, 0.09),
        (0.06, -0.26, 0.32, 0.10),
        (0.20, 0.02, 0.40, 0.11),
    ]
    for ci, (cx, cy, ch, cr) in enumerate(chimneys):
        spire = make_revolved_profile(
            f"tr_ch_{ci}",
            [(cr * 1.15, 0.0), (cr * 0.92, ch * 0.35), (cr * 0.62, ch * 0.72), (cr * 0.46, ch * 0.92), (cr * 0.36, ch)],
            segments=18, mat=m["ivory"] if ci % 2 == 0 else m["sandstone"],
        )
        parts.append(_place(spire, (cx, cy, 0.80)))
        cap = make_revolved_profile(
            f"tr_ch_cap_{ci}",
            [(cr * 0.42, 0.0), (cr * 0.88, ch * 0.10), (cr * 0.76, ch * 0.22), (cr * 0.12, ch * 0.32)],
            segments=18, mat=m["red_stone"],
        )
        parts.append(_place(cap, (cx, cy, 0.80 + ch * 0.94)))

    # 5 tiny colorful ribbed Cappadocia hot-air balloons hovering above the valley on fine brass display rods
    balloons = [
        (-0.26, -0.04, 1.48, 0.10, m["coral"]),
        (0.02, 0.12, 1.62, 0.12, m["turq"]),
        (0.28, -0.06, 1.54, 0.095, m["gold"]),
        (-0.10, 0.22, 1.40, 0.085, m["cobalt"]),
        (0.18, -0.22, 1.44, 0.080, m["emerald"]),
    ]
    for bi, (bx, by, bz, br, bmat) in enumerate(balloons):
        # Fine vertical brass support wire
        parts.append(build_sculpted_limb(f"tr_bwire_{bi}", [(bx, by, 0.82), (bx, by, bz - br * 1.25)], [(0.004, 0.004), (0.004, 0.004)], segments=6, mat=m["brass"]))
        # Ribbed teardrop balloon envelope
        env = make_revolved_profile(
            f"tr_bal_{bi}",
            [(br * 0.24, 0.0), (br * 0.68, br * 0.65), (br, br * 1.25), (br * 0.88, br * 1.78), (br * 0.36, br * 2.12), (0.005, br * 2.20)],
            segments=20, mat=bmat,
        )
        parts.append(_place(env, (bx, by, bz - br * 0.8)))
        # Tiny woven basket below balloon
        parts.append(make_beveled_box(f"tr_bbask_{bi}", (br * 0.42, br * 0.42, br * 0.38), (bx, by, bz - br * 1.08), bevel=0.005, mat=m["walnut"]))

    return join_objects(parts, "tr_fairy_chimneys")


def build_tr_galata_model() -> bpy.types.Object:
    """Galata-inspired medieval stone watchtower architectural scale model (0.9 m model on 0.72 m pedestal)."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Display pedestal (0.72 m)
    parts.append(make_plinth_r4("tr_gal_pl", width=0.56, depth=0.56, height=0.72, mat=m["walnut"]))
    z0 = 0.72

    # Stepped octagonal masonry foundation + cylindrical rusticated stone tower shaft (0.64 m tall)
    parts.append(make_revolved_profile(
        "tr_gal_base",
        [(0.22, z0), (0.21, z0 + 0.08), (0.18, z0 + 0.14), (0.175, z0 + 0.62), (0.195, z0 + 0.66)],
        segments=32, mat=m["sandstone"],
    ))
    # Horizontal stone stringcourse bands
    for sz in (0.22, 0.38, 0.54):
        bpy.ops.mesh.primitive_torus_add(major_segments=32, minor_segments=10, major_radius=0.180, minor_radius=0.012, location=(0, 0, z0 + sz))
        band = bpy.context.active_object
        band.name = f"tr_gal_band_{sz}"
        _assign_mat(band, m["ivory"])
        parts.append(band)

    # 12 arched observation windows around upper gallery + cantilevered stone corbel brackets & observation balcony railing
    for wi in range(12):
        ang = (wi / 12.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        # Window recess on upper drum
        win = make_beveled_box(f"tr_gal_w_{wi}", (0.044, 0.030, 0.095), (0, 0, 0), bevel=0.005, mat=m["cobalt"])
        parts.append(_place(win, (ca * 0.175, sa * 0.175, z0 + 0.58), (0, 0, ang + math.pi * 0.5)))
        # Stone corbel bracket under balcony
        corb = make_beveled_box(f"tr_gal_c_{wi}", (0.024, 0.056, 0.048), (0, 0, 0), bevel=0.004, mat=m["ivory"])
        parts.append(_place(corb, (ca * 0.196, sa * 0.196, z0 + 0.65), (0, 0, ang + math.pi * 0.5)))
        # Balcony balustrade post
        post = make_beveled_box(f"tr_gal_p_{wi}", (0.014, 0.014, 0.068), (ca * 0.218, sa * 0.218, z0 + 0.71), bevel=0.002, mat=m["bronze"])
        parts.append(post)

    # Observation balcony slab & handrail ring
    parts.append(make_revolved_profile("tr_gal_balc", [(0.18, z0 + 0.66), (0.23, z0 + 0.675), (0.23, z0 + 0.695), (0.17, z0 + 0.695)], segments=32, mat=m["ivory"]))
    bpy.ops.mesh.primitive_torus_add(major_segments=32, minor_segments=10, major_radius=0.220, minor_radius=0.008, location=(0, 0, z0 + 0.745))
    rail = bpy.context.active_object
    rail.name = "tr_gal_rail"
    _assign_mat(rail, m["bronze"])
    parts.append(rail)

    # Upper drum + iconic conical lead roof with 8 dormer windows + brass finial
    parts.append(make_revolved_profile(
        "tr_gal_cone",
        [(0.165, z0 + 0.69), (0.165, z0 + 0.78), (0.185, z0 + 0.79), (0.014, z0 + 1.14), (0.005, z0 + 1.24)],
        segments=32, mat=m["cobalt"],
    ))
    for di in range(8):
        ang = (di / 8.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        dorm = make_beveled_box(f"tr_gal_d_{di}", (0.034, 0.044, 0.052), (0, 0, 0), bevel=0.005, mat=m["gold"])
        parts.append(_place(dorm, (ca * 0.145, sa * 0.145, z0 + 0.85), (0, 0, ang + math.pi * 0.5)))

    return join_objects(parts, "tr_galata_model")


def build_tr_gulet() -> bpy.types.Object:
    """Traditional Bodrum wooden sailing gulet scale model on carved cradle plinth."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Display plinth & cradle chocks (0.78 m tall)
    parts.append(make_plinth_r4("tr_gul_pl", width=0.50, depth=1.18, height=0.78, mat=m["ivory"]))
    for cy in (-0.28, 0.28):
        parts.append(make_beveled_box(f"tr_gul_chock_{cy}", (0.28, 0.05, 0.12), (0, cy, 0.84), bevel=0.008, mat=m["walnut"]))

    # Sculpted curved wooden gulet hull (broad rounded stern, sweeping bowsprit)
    hull_pts = [
        (0, 0.56, 0.96),
        (0, 0.42, 0.92),
        (0, 0.16, 0.90),
        (0, -0.14, 0.91),
        (0, -0.42, 0.96),
        (0, -0.58, 1.04),
    ]
    hull_r = [
        (0.11, 0.09),
        (0.18, 0.11),
        (0.22, 0.12),
        (0.20, 0.11),
        (0.12, 0.10),
        (0.025, 0.06),
    ]
    hull = build_sculpted_limb("tr_gul_hull", hull_pts, hull_r, segments=22, mat=m["cedar"])
    parts.append(hull)
    # Teak deck cabin & brass portholes
    parts.append(make_beveled_box("tr_gul_cabin", (0.26, 0.44, 0.10), (0, 0.08, 1.04), bevel=0.018, mat=m["walnut"]))
    for side in (-1.0, 1.0):
        for pi, py in enumerate((-0.06, 0.06, 0.18)):
            bpy.ops.mesh.primitive_torus_add(major_segments=14, minor_segments=6, major_radius=0.020, minor_radius=0.005, location=(side * 0.135, py, 1.05), rotation=(0, math.pi * 0.5, 0))
            ph = bpy.context.active_object
            ph.name = f"tr_gul_ph_{side}_{pi}"
            _assign_mat(ph, m["brass"])
            parts.append(ph)
    # Bowsprit spar
    parts.append(build_sculpted_limb("tr_gul_bowsprit", [(0, -0.50, 1.02), (0, -0.78, 1.12)], [(0.016, 0.016), (0.008, 0.008)], segments=10, mat=m["walnut"]))

    # Twin masts (foremast & mainmast) + booms + billowing billow-curved canvas sails + brass rigging stays!
    for mi, (my, mh, boom_len) in enumerate([(-0.18, 0.78, 0.34), (0.18, 0.68, 0.30)]):
        parts.append(build_sculpted_limb(f"tr_gul_mast_{mi}", [(0, my, 1.02), (0, my, 1.02 + mh)], [(0.018, 0.018), (0.009, 0.009)], segments=12, mat=m["walnut"]))
        parts.append(build_sculpted_limb(f"tr_gul_boom_{mi}", [(0, my, 1.16), (0, my + boom_len, 1.19)], [(0.012, 0.012), (0.009, 0.009)], segments=10, mat=m["walnut"]))
        # Billowing curved gaff sail mesh (12x12 curved grid)
        sm = bpy.data.meshes.new(f"tr_gul_sail_{mi}")
        bm = bmesh.new()
        g = []
        for iz in range(10):
            vz = iz / 9.0
            row = []
            w_cur = boom_len * (1.0 - 0.82 * vz)
            for ix in range(8):
                vx = ix / 7.0
                sy = my + 0.02 + vx * w_cur
                sz = 1.17 + vz * (mh - 0.18)
                billow_x = 0.065 * math.sin(vx * math.pi) * math.sin(vz * math.pi)
                row.append(bm.verts.new((billow_x, sy, sz)))
            g.append(row)
        for iz in range(9):
            for ix in range(7):
                bm.faces.new((g[iz][ix], g[iz][ix + 1], g[iz + 1][ix + 1], g[iz + 1][ix]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(sm)
        bm.free()
        sail = bpy.data.objects.new(f"tr_gul_sail_{mi}", sm)
        _link(sail)
        _assign_mat(sail, m["linen"])
        set_smooth(sail, 55.0)
        parts.append(sail)
        # Rigging shrouds
        for side in (-1.0, 1.0):
            parts.append(build_sculpted_limb(f"tr_gul_stay_{mi}_{side}", [(side * 0.16, my, 1.02), (0, my, 1.00 + mh * 0.92)], [(0.004, 0.004), (0.003, 0.003)], segments=6, mat=m["brass"]))

    return join_objects(parts, "tr_gulet")


# ── 11 FURNITURE & SMALL CULTURAL OBJECTS ────────────────────────────────────

def build_tr_sedir() -> bpy.types.Object:
    """Low Ottoman window divan (sedir) with carved walnut frame & 10 patterned cushions and bolsters."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Carved walnut plinth frame & legs (1.95 x 0.78 x 0.36 m)
    parts.append(make_beveled_box("tr_sed_frame", (1.96, 0.78, 0.14), (0, 0, 0.24), bevel=0.016, mat=m["walnut"]))
    for sx in (-0.88, 0.0, 0.88):
        for sy in (-0.30, 0.30):
            parts.append(make_beveled_box(f"tr_sed_leg_{sx}_{sy}", (0.09, 0.09, 0.20), (sx, sy, 0.10), bevel=0.012, mat=m["walnut"]))
    # Quilted seat mattress
    parts.append(make_beveled_box("tr_sed_matt", (1.90, 0.74, 0.14), (0, 0, 0.38), bevel=0.035, mat=m["coral"]))
    # 6 backrest patterned cushions + 2 cylindrical end bolsters + 2 accent throw cushions = 10 cushions!
    c_mats = [m["cobalt"], m["turq"], m["emerald"], m["velvet_red"], m["cobalt"], m["turq"]]
    for i in range(6):
        cx = -0.75 + i * 0.30
        c = make_beveled_box(f"tr_sed_bc_{i}", (0.28, 0.14, 0.34), (0, 0, 0), bevel=0.042, mat=c_mats[i])
        parts.append(_place(c, (cx, 0.25, 0.60), (-0.18, 0, 0)))
    for side in (-1.0, 1.0):
        bol = make_revolved_profile(f"tr_sed_bol_{side}", [(0.085, -0.26), (0.105, -0.20), (0.105, 0.20), (0.085, 0.26)], segments=16, mat=m["gold"])
        parts.append(_place(bol, (side * 0.84, -0.02, 0.54), (math.pi * 0.5, 0, 0)))
        thr = make_beveled_box(f"tr_sed_thr_{side}", (0.26, 0.10, 0.26), (0, 0, 0), bevel=0.035, mat=m["iznik"])
        parts.append(_place(thr, (side * 0.58, 0.08, 0.54), (-0.28, side * 0.25, side * 0.30)))
    return join_objects(parts, "tr_sedir")


def build_tr_sedef_table() -> bpy.types.Object:
    """Octagonal Ottoman walnut coffee/tea table (sehpa) with mother-of-pearl geometric inlay & arched legs."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Octagonal tabletop with inlaid mother-of-pearl star & rim
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.38, depth=0.045, location=(0, 0, 0.56))
    top = bpy.context.active_object
    top.name = "tr_st_top"
    _assign_mat(top, m["walnut"])
    parts.append(top)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.18, depth=0.049, location=(0, 0, 0.56))
    star = bpy.context.active_object
    star.name = "tr_st_star"
    _assign_mat(star, m["pearl"])
    parts.append(star)
    # 8 arched skirt panels & legs with mother-of-pearl dots
    for i in range(8):
        ang = (i / 8.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(make_beveled_box(f"tr_st_leg_{i}", (0.055, 0.055, 0.54), (ca * 0.28, sa * 0.28, 0.27), bevel=0.008, mat=m["walnut"]))
        # Mother-of-pearl dot inlays along each leg
        for dz in (0.14, 0.28, 0.42):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.012, location=(ca * 0.31, sa * 0.31, dz))
            dot = bpy.context.active_object
            dot.name = f"tr_st_dot_{i}_{dz}"
            _assign_mat(dot, m["pearl"])
            parts.append(dot)
    return join_objects(parts, "tr_sedef_table")


def build_tr_tea() -> bpy.types.Object:
    """Turkish tea service on brass tray: double-stacked teapot (caydanlik), 4 slender tulip glasses w/ saucers & lidded sugar bowl."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Round chased brass serving tray on low stand
    parts.append(make_revolved_profile("tr_tea_tray", [(0.02, 0.0), (0.30, 0.01), (0.34, 0.035), (0.32, 0.04), (0.02, 0.02)], segments=32, mat=m["brass"]))
    # Double-stacked caydanlik (lower boiler + upper steeping pot + finial lid)
    parts.append(_place(make_revolved_profile(
        "tr_tea_pot",
        [
            (0.065, 0.02), (0.095, 0.08), (0.085, 0.15), (0.055, 0.18),
            (0.058, 0.19), (0.078, 0.24), (0.068, 0.31), (0.046, 0.34), (0.016, 0.38),
        ], segments=24, mat=m["copper"],
    ), (-0.08, 0.04, 0.0)))
    # 4 slender-waisted tulip tea glasses on saucers
    for i in range(4):
        ang = (i / 4.0) * math.tau + 0.35
        gx, gy = 0.08 + math.cos(ang) * 0.12, -0.02 + math.sin(ang) * 0.12
        parts.append(_place(make_revolved_profile(f"tr_tsauc_{i}", [(0.03, 0.02), (0.055, 0.032), (0.048, 0.036)], segments=16, mat=m["pearl"]), (gx, gy, 0.0)))
        parts.append(_place(make_revolved_profile(
            f"tr_tglass_{i}",
            [(0.022, 0.034), (0.028, 0.065), (0.020, 0.092), (0.029, 0.124), (0.026, 0.124)],
            segments=16, mat=m["coral"],
        ), (gx, gy, 0.0)))
    # Lidded brass sugar bowl
    parts.append(_place(make_revolved_profile("tr_tsug", [(0.038, 0.02), (0.056, 0.06), (0.048, 0.10), (0.014, 0.13)], segments=18, mat=m["brass"]), (-0.06, -0.14, 0.0)))
    return join_objects(parts, "tr_tea")


def build_tr_coffee() -> bpy.types.Object:
    """Turkish coffee service: hammered copper cezve with long handle, 2 small fincan cups, & lidded brass Turkish delight box with cubes."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    parts.append(make_revolved_profile("tr_cof_tray", [(0.02, 0.0), (0.26, 0.01), (0.29, 0.032), (0.27, 0.036), (0.02, 0.02)], segments=28, mat=m["brass"]))
    # Copper cezve pot + angled brass handle
    parts.append(_place(make_revolved_profile("tr_cezve", [(0.048, 0.02), (0.058, 0.05), (0.042, 0.11), (0.046, 0.13)], segments=20, mat=m["copper"]), (-0.08, 0.04, 0.0)))
    parts.append(build_sculpted_limb("tr_cez_h", [(-0.12, 0.04, 0.11), (-0.25, 0.06, 0.16)], [(0.008, 0.006), (0.010, 0.007)], segments=8, mat=m["brass"]))
    # 2 porcelain fincan cups in brass holders
    for ci, (cx, cy) in enumerate([(0.08, 0.08), (0.10, -0.06)]):
        parts.append(_place(make_revolved_profile(f"tr_fin_{ci}", [(0.026, 0.02), (0.034, 0.055), (0.038, 0.085), (0.034, 0.085)], segments=16, mat=m["pearl"]), (cx, cy, 0.0)))
    # Lidded Turkish delight (lokum) bowl with pink/emerald cubes
    parts.append(_place(make_revolved_profile("tr_lok_bowl", [(0.045, 0.02), (0.072, 0.055), (0.068, 0.075)], segments=18, mat=m["brass"]), (-0.04, -0.11, 0.0)))
    for li, (lx, ly, lz, lmat) in enumerate([(-0.06, -0.10, 0.075, m["coral"]), (-0.02, -0.12, 0.075, m["emerald"]), (-0.04, -0.11, 0.095, m["gold"])]):
        parts.append(make_beveled_box(f"tr_lok_{li}", (0.024, 0.024, 0.022), (lx, ly, lz), bevel=0.004, mat=lmat))
    return join_objects(parts, "tr_coffee")


def build_tr_mangal() -> bpy.types.Object:
    """Tall palace brass brazier (mangal) with wide chased rim, sculpted tripod/base & pierced domed lid."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Wide octagonal brass tray base + turned pedestal + ribbed brazier bowl + tall pointed pierced dome lid + finial
    parts.append(make_revolved_profile(
        "tr_mangal_body",
        [
            (0.42, 0.0), (0.44, 0.04), (0.28, 0.07), (0.18, 0.14), (0.14, 0.34),
            (0.24, 0.44), (0.36, 0.56), (0.42, 0.62), (0.34, 0.66), (0.30, 0.72),
            (0.28, 0.88), (0.22, 1.06), (0.12, 1.22), (0.04, 1.32), (0.06, 1.38), (0.008, 1.48),
        ],
        segments=32, mat=m["brass"],
    ))
    # 8 decorative pierced brass ribs & scrolled handles around bowl
    for i in range(8):
        ang = (i / 8.0) * math.tau
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(build_sculpted_limb(
            f"tr_mg_rib_{i}",
            [(ca * 0.31, sa * 0.31, 0.72), (ca * 0.25, sa * 0.25, 1.00), (ca * 0.10, sa * 0.10, 1.24)],
            [(0.014, 0.012), (0.012, 0.010), (0.008, 0.008)], segments=8, mat=m["gold"],
        ))
    return join_objects(parts, "tr_mangal")


def build_tr_mosaic_lamps() -> bpy.types.Object:
    """Hanging chandelier cluster of 9 colored Turkish mosaic glass globes on brass chains."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Brass canopy crown at ceiling (local Z=1.35 top -> hanging down to Z=0)
    parts.append(make_revolved_profile("tr_ml_canopy", [(0.34, 1.36), (0.36, 1.30), (0.28, 1.24), (0.08, 1.20)], segments=24, mat=m["brass"]))
    lamp_mats = [m["coral"], m["turq"], m["cobalt"], m["gold"], m["emerald"]]
    # 1 center + 8 spiral-tiered hanging mosaic glass globes
    positions = [(0.0, 0.0, 0.24)]
    for i in range(8):
        ang = (i / 8.0) * math.tau
        r = 0.26 if i % 2 == 0 else 0.18
        z = 0.38 + (i % 4) * 0.15
        positions.append((math.cos(ang) * r, math.sin(ang) * r, z))

    for li, (lx, ly, lz) in enumerate(positions):
        # Brass chain rod + top/bottom filigree caps + faceted mosaic glass globe
        parts.append(build_sculpted_limb(f"tr_ml_ch_{li}", [(lx, ly, 1.28), (lx, ly, lz + 0.14)], [(0.006, 0.006), (0.006, 0.006)], segments=6, mat=m["brass"]))
        parts.append(_place(make_revolved_profile(
            f"tr_ml_cap_{li}",
            [(0.01, -0.14), (0.048, -0.09), (0.052, 0.09), (0.02, 0.14)], segments=14, mat=m["brass"],
        ), (lx, ly, lz)))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=12, radius=0.092, location=(lx, ly, lz))
        gl = bpy.context.active_object
        gl.name = f"tr_ml_gl_{li}"
        _assign_mat(gl, lamp_mats[li % len(lamp_mats)])
        set_smooth(gl, 45.0)
        parts.append(gl)
    return join_objects(parts, "tr_mosaic_lamps")


def build_tr_laledan() -> bpy.types.Object:
    """Pair of tall narrow-necked Ottoman ceramic tulip vases (laledan) holding single sculpted tulips."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    for side, vmat, tmat in ((-1.0, m["turq"], m["coral"]), (1.0, m["cobalt"], m["gold"])):
        ox = side * 0.14
        vase = make_revolved_profile(
            f"tr_lal_v_{side}",
            [(0.06, 0.0), (0.095, 0.09), (0.088, 0.18), (0.032, 0.26), (0.022, 0.44), (0.036, 0.48), (0.028, 0.48)],
            segments=24, mat=vmat,
        )
        parts.append(_place(vase, (ox, 0, 0)))
        # Stem + curved leaf + 6-petal tulip chalice
        parts.append(build_sculpted_limb(f"tr_lal_st_{side}", [(ox, 0, 0.44), (ox + side * 0.02, 0, 0.62)], [(0.007, 0.007), (0.005, 0.005)], segments=8, mat=m["foliage"]))
        for pi in range(6):
            ang = (pi / 6.0) * math.tau
            px = ox + side * 0.02 + math.cos(ang) * 0.018
            py = math.sin(ang) * 0.018
            parts.append(build_sculpted_limb(
                f"tr_lal_p_{side}_{pi}",
                [(px * 0.99, py, 0.61), (px + math.cos(ang) * 0.018, py + math.sin(ang) * 0.018, 0.66), (px + math.cos(ang) * 0.008, py + math.sin(ang) * 0.008, 0.71)],
                [(0.010, 0.006), (0.016, 0.007), (0.006, 0.004)], segments=6, mat=tmat,
            ))
    return join_objects(parts, "tr_laledan")


def build_tr_saz() -> bpy.types.Object:
    """Traditional long-necked Turkish lute (saz / baglama) displayed upright on a carved walnut stand."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Stand base & cradle
    parts.append(make_beveled_box("tr_saz_base", (0.36, 0.34, 0.04), (0, 0, 0.02), bevel=0.008, mat=m["walnut"]))
    parts.append(make_beveled_box("tr_saz_post", (0.05, 0.05, 0.72), (0, 0.10, 0.38), bevel=0.006, mat=m["walnut"]))
    parts.append(make_beveled_box("tr_saz_yoke", (0.16, 0.12, 0.04), (0, 0.04, 0.72), bevel=0.006, mat=m["brass"]))

    # Pear-shaped ribbed mulberry soundbox (tekne) + pale spruce soundboard + long fretted neck + 7 tuning pegs
    body = make_revolved_profile(
        "tr_saz_bowl",
        [(0.02, 0.10), (0.12, 0.18), (0.155, 0.30), (0.125, 0.44), (0.065, 0.54), (0.028, 0.60)],
        segments=24, mat=m["cedar"],
    )
    body.scale = (1.0, 0.72, 1.0)
    parts.append(_place(body, (0, 0.0, 0.0)))
    # Soundboard front face
    parts.append(make_beveled_box("tr_saz_top", (0.24, 0.018, 0.40), (0, -0.095, 0.34), bevel=0.012, mat=m["ivory"]))
    # Long slender fretted neck + headstock + tuning pegs
    parts.append(make_beveled_box("tr_saz_neck", (0.036, 0.028, 0.72), (0, -0.04, 0.94), bevel=0.005, mat=m["walnut"]))
    for fi in range(12):
        parts.append(make_beveled_box(f"tr_saz_fr_{fi}", (0.040, 0.032, 0.004), (0, -0.04, 0.62 + fi * 0.048), bevel=0.001, mat=m["brass"]))
    for pi in range(7):
        side = -1.0 if pi % 2 == 0 else 1.0
        parts.append(build_sculpted_limb(
            f"tr_saz_peg_{pi}",
            [(side * 0.015, -0.04, 1.18 + pi * 0.018), (side * 0.065, -0.04, 1.18 + pi * 0.018)],
            [(0.006, 0.006), (0.009, 0.009)], segments=8, mat=m["walnut"],
        ))
    return join_objects(parts, "tr_saz")


def build_tr_kilims() -> bpy.types.Object:
    """Three layered patterned Anatolian woven kilims with braided fringes & tassels."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Main flat floor kilim + angled overlapping runner + rolled kilim accent
    parts.append(make_beveled_box("tr_kil_1", (2.10, 1.40, 0.022), (0, 0, 0.011), bevel=0.005, mat=m["coral"]))
    parts.append(make_beveled_box("tr_kil_1_in", (1.68, 1.02, 0.025), (0, 0, 0.012), bevel=0.004, mat=m["cobalt"]))
    # Geometric stepped Anatolian lozenge medallions (elibelinde-inspired geometric diamonds)
    for mx in (-0.52, 0.0, 0.52):
        med = make_beveled_box(f"tr_kil_m_{mx}", (0.34, 0.34, 0.028), (0, 0, 0), bevel=0.004, mat=m["ivory"])
        parts.append(_place(med, (mx, 0, 0.014), (0, 0, math.pi * 0.25)))
        med2 = make_beveled_box(f"tr_kil_m2_{mx}", (0.18, 0.18, 0.031), (0, 0, 0), bevel=0.003, mat=m["gold"])
        parts.append(_place(med2, (mx, 0, 0.015), (0, 0, math.pi * 0.25)))
    # Fringed tassels at both short ends
    for sx in (-1.08, 1.08):
        for ti in range(12):
            ty = -0.62 + ti * (1.24 / 11.0)
            parts.append(make_beveled_box(f"tr_kt_{sx}_{ti}", (0.09, 0.016, 0.012), (sx, ty, 0.006), bevel=0.002, mat=m["linen"]))
    # Second woven runner & third neatly rolled kilim beside it
    r2 = make_beveled_box("tr_kil_2", (1.15, 0.65, 0.022), (0, 0, 0), bevel=0.004, mat=m["emerald"])
    parts.append(_place(r2, (0.55, 0.42, 0.026), (0, 0, 0.22)))
    roll = make_revolved_profile("tr_kil_3", [(0.085, -0.45), (0.088, 0.45)], segments=20, mat=m["turq"])
    parts.append(_place(roll, (-0.82, 0.58, 0.095), (math.pi * 0.5, 0, 0.15)))
    return join_objects(parts, "tr_kilims")


def build_tr_tile_plates() -> bpy.types.Object:
    """Display of 6 large glazed Iznik decorative plates mounted on a two-tier carved walnut gallery rack."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Two-tier walnut display rack
    parts.append(make_beveled_box("tr_pl_base", (1.34, 0.40, 0.06), (0, 0, 0.03), bevel=0.01, mat=m["walnut"]))
    for sx in (-0.62, 0.0, 0.62):
        parts.append(make_beveled_box(f"tr_pl_up_{sx}", (0.055, 0.055, 1.38), (sx, 0.12, 0.72), bevel=0.008, mat=m["walnut"]))
    for rz in (0.48, 0.96, 1.38):
        parts.append(make_beveled_box(f"tr_pl_sh_{rz}", (1.32, 0.18, 0.04), (0, 0.06, rz), bevel=0.008, mat=m["walnut"]))
    # 6 large glazed Iznik ceramic plates (3 bottom tier, 3 top tier)
    for row, rz in enumerate((0.68, 1.16)):
        for col, cx in enumerate((-0.42, 0.0, 0.42)):
            plate = make_revolved_profile(
                f"tr_plate_{row}_{col}",
                [(0.0, 0.0), (0.11, 0.005), (0.175, 0.032), (0.185, 0.038), (0.175, 0.040)],
                segments=24, mat=m["iznik"] if (row + col) % 2 == 0 else m["cobalt"],
            )
            parts.append(_place(plate, (cx, 0.02, rz), (math.radians(78), 0, 0)))
    return join_objects(parts, "tr_tile_plates")


def build_tr_tulip_planters() -> bpy.types.Object:
    """Large glazed Iznik ceramic palace planter overflowing with sculpted red, gold & white Ottoman tulips."""
    m = _mats()
    parts: list[bpy.types.Object] = []
    # Octagonal Iznik ceramic urn planter with brass rim & feet
    parts.append(make_revolved_profile(
        "tr_tp_pot",
        [(0.20, 0.0), (0.24, 0.06), (0.20, 0.12), (0.30, 0.34), (0.32, 0.54), (0.28, 0.60), (0.31, 0.64), (0.26, 0.64)],
        segments=24, mat=m["iznik"],
    ))
    bpy.ops.mesh.primitive_torus_add(major_segments=24, minor_segments=8, major_radius=0.30, minor_radius=0.015, location=(0, 0, 0.63))
    rim = bpy.context.active_object
    rim.name = "tr_tp_rim"
    _assign_mat(rim, m["brass"])
    parts.append(rim)
    # 9 sculpted tulips + arching lance leaves
    t_mats = [m["coral"], m["gold"], m["pearl"]]
    for ti in range(9):
        ang = (ti / 9.0) * math.tau
        rad = 0.04 if ti == 0 else (0.11 if ti < 5 else 0.18)
        tx, ty = math.cos(ang) * rad, math.sin(ang) * rad
        th = 0.98 if ti == 0 else (0.90 if ti < 5 else 0.82)
        parts.append(build_sculpted_limb(f"tr_tp_st_{ti}", [(tx * 0.6, ty * 0.6, 0.58), (tx * 1.15, ty * 1.15, th)], [(0.009, 0.009), (0.006, 0.006)], segments=8, mat=m["foliage"]))
        # Curved leaf
        parts.append(build_sculpted_limb(
            f"tr_tp_lf_{ti}",
            [(tx * 0.7, ty * 0.7, 0.58), (tx * 1.45, ty * 1.45, 0.76), (tx * 1.80, ty * 1.80, 0.68)],
            [(0.022, 0.006), (0.024, 0.005), (0.006, 0.003)], segments=6, mat=m["foliage"],
        ))
        # Tulip cup
        cup = make_revolved_profile(f"tr_tp_c_{ti}", [(0.008, 0.0), (0.032, 0.03), (0.036, 0.075), (0.022, 0.11)], segments=12, mat=t_mats[ti % 3])
        parts.append(_place(cup, (tx * 1.15, ty * 1.15, th)))
    return join_objects(parts, "tr_tulip_planters")


# ── 3 FRAMES (Part 3.5) ──────────────────────────────────────────────────────

def build_tr_frame_1() -> bpy.types.Object:
    """Default frame: gilded Ottoman frame with carved tulip corner bosses."""
    m = _mats()
    f = make_frame_r7("tr_f1_base", width=1.10, height=0.86, moulding_w=0.09, mat_outer=m["gold"], mat_liner=m["ivory"])
    parts = [f]
    for sx in (-0.52, 0.52):
        for sz in (0.08, 0.88):
            parts.append(make_beveled_box(f"tr_f1_c_{sx}_{sz}", (0.08, 0.055, 0.08), (sx, -0.02, sz), bevel=0.015, mat=m["coral"]))
    return join_objects(parts, "tr_frame_1")


def build_tr_frame_2() -> bpy.types.Object:
    """Iznik glazed tile border frame."""
    m = _mats()
    return make_frame_r7("tr_frame_2", width=1.10, height=0.86, moulding_w=0.10, mat_outer=m["iznik"], mat_liner=m["turq"])


def build_tr_frame_3() -> bpy.types.Object:
    """Walnut gallery frame inlaid with mother-of-pearl dots."""
    m = _mats()
    f = make_frame_r7("tr_f3_base", width=1.10, height=0.86, moulding_w=0.085, mat_outer=m["walnut"], mat_liner=m["gold"])
    parts = [f]
    for sx in (-0.48, 0.0, 0.48):
        for sz in (0.06, 0.90):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=8, radius=0.014, location=(sx, -0.03, sz))
            d = bpy.context.active_object
            d.name = f"tr_f3_d_{sx}_{sz}"
            _assign_mat(d, m["pearl"])
            parts.append(d)
    return join_objects(parts, "tr_frame_3")
