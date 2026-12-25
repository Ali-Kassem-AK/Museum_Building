"""
T-EGY-005 — HERO Egyptian Temple Seated Guardian Kings (`egy_colossus_l` & `egy_colossus_r`).
Rework #1:
  - Arched sculpted nemes hood positioned strictly BEHIND the face plane so 100% of the regal
    sculpted face, brows, almond inlaid eyes, nose, lips, and cheekbones are unobstructed.
  - Snug sloping conical 4-tier usekh collar hugging neck & shoulders (zero floating rings).
  - Seamless braided royal chin beard joining chin directly to chest collar.
  - Twin striped lapis-and-gold front lappets curving cleanly down over outer collar edges.
  - Zero invented hieroglyphs.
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

from common import GLB_OUT_DIR, PROOF_OUT_DIR, egy_materials, ensure_dirs, make_extruded_polygon
from phase9_lib.pipeline import export_asset_pipeline
from phase9_lib.recipes import join_objects, make_beveled_box, revolve_profile, set_smooth
from phase9_lib.statues import (
    build_draped_kilt_or_robe,
    build_human_hand,
    build_human_head,
    build_sculpted_limb,
)


def _add_royal_face_features(
    parts: list[bpy.types.Object],
    head_base_z: float,
    head_y: float,
    head_h: float,
    mats: dict,
    prefix: str,
) -> None:
    """Adds subtle carved almond eyes and kohl brows flush inside build_human_head sockets."""
    s = head_h / 0.24
    # Subtle curved lapis kohl almond eye & eyelid rim flush in sockets
    for sx in (-1.0, 1.0):
        ex = sx * 0.032 * s
        parts.append(make_beveled_box(
            f"{prefix}_eye_kohl_{sx}",
            (0.034 * s, 0.011 * s, 0.014 * s),
            (ex, head_y - 0.090 * s, head_base_z + 0.136 * s),
            bevel=0.005 * s,
            segments=1,
            mat=mats["lapis"],
        ))
        parts.append(make_beveled_box(
            f"{prefix}_brow_{sx}",
            (0.038 * s, 0.012 * s, 0.008 * s),
            (ex, head_y - 0.094 * s, head_base_z + 0.156 * s),
            bevel=0.003 * s,
            segments=1,
            mat=mats["cobalt"],
        ))


def _add_nemes_headdress(
    parts: list[bpy.types.Object],
    head_base_z: float,
    head_y: float,
    head_h: float,
    mats: dict,
    prefix: str,
) -> None:
    """
    Smooth arched Egyptian nemes headdress framed cleanly BEHIND the face plane.
    Uses exact build_human_head proportions (s = head_h / 0.24; chin at head_base_z,
    crown at head_base_z + head_h, face front at y = head_y - 0.11*s).
    """
    s = head_h / 0.24

    # 1. Arched crown cap sitting cleanly over the upper skull (never descending over eyes!)
    mesh = bpy.data.meshes.new(f"{prefix}_nemes_cap")
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=14, radius=1.0)
    for v in bm.verts:
        # Keep strictly upper-rear hemisphere arching smoothly behind ears
        v.co.x *= 0.106 * s
        v.co.y *= 0.125 * s
        v.co.z *= 0.095 * s
        # Flatten bottom smoothly back behind temples
        if v.co.z < -0.02 * s:
            v.co.z = -0.02 * s
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    cap = bpy.data.objects.new(f"{prefix}_nemes_cap", mesh)
    cap.location = (0.0, head_y + 0.018 * s, head_base_z + 0.188 * s)
    bpy.context.scene.collection.objects.link(cap)
    cap.data.materials.append(mats["cobalt"])
    set_smooth(cap, 65.0)
    parts.append(cap)

    # 2. Flared curved nemes side wings sitting STRICTLY BEHIND the ears/cheeks (y >= head_y + 0.045*s)
    wing_pts = [
        (-0.100 * s, 0.228 * s),
        (0.000 * s, 0.268 * s),
        (0.100 * s, 0.228 * s),
        (0.195 * s, 0.115 * s),
        (0.180 * s, -0.045 * s),
        (0.095 * s, -0.068 * s),
        (-0.095 * s, -0.068 * s),
        (-0.180 * s, -0.045 * s),
        (-0.195 * s, 0.115 * s),
    ]
    wing = make_extruded_polygon(
        f"{prefix}_nemes_wings",
        wing_pts,
        0.105 * s,
        (0.0, head_y + 0.092 * s, head_base_z),
        mat=mats["cobalt"],
        bevel=0.022 * s,
    )
    set_smooth(wing, 58.0)
    parts.append(wing)

    # Flush curved gold stripes inlaid STRICTLY inside the nemes wing silhouette (zero protruding pegs!)
    for sx in (-1.0, 1.0):
        for zi, (zz, inner_x, outer_x) in enumerate((
            (0.185, 0.088, 0.132),
            (0.125, 0.095, 0.168),
            (0.065, 0.098, 0.172),
            (0.005, 0.094, 0.162),
        )):
            w_len = (outer_x - inner_x) * s
            w_cx = sx * ((inner_x + outer_x) * 0.5) * s
            parts.append(make_beveled_box(
                f"{prefix}_wstripe_{sx}_{zi}",
                (w_len, 0.018 * s, 0.014 * s),
                (w_cx, head_y + 0.044 * s, head_base_z + zz * s),
                bevel=0.004 * s,
                segments=1,
                mat=mats["gold"],
            ))

    # 3. Curved gold brow headband sitting high across upper forehead above brows
    band_pts = [
        (math.sin(a) * 0.102 * s, -math.cos(a) * 0.106 * s)
        for a in [math.radians(-68 + i * 13.6) for i in range(11)]
    ]
    band = build_sculpted_limb(
        f"{prefix}_brow_band",
        [(bx, head_y + by + 0.006 * s, head_base_z + 0.182 * s) for bx, by in band_pts],
        [(0.012 * s, 0.016 * s)] * len(band_pts),
        segments=8,
        mat=mats["gold"],
    )
    parts.append(band)

    # Subtle gold royal solar crest emblem on center of forehead band
    crest_pts = [
        (math.cos(a) * 0.018 * s, math.sin(a) * 0.026 * s)
        for a in (k * math.tau / 14 for k in range(14))
    ]
    parts.append(make_extruded_polygon(
        f"{prefix}_crest",
        crest_pts,
        0.020 * s,
        (0.0, head_y - 0.104 * s, head_base_z + 0.204 * s),
        mat=mats["gold"],
        bevel=0.004 * s,
    ))

    # 4. Twin striped front lappets framing cheeks & resting smoothly ON outer shoulders
    for sx in (-1.0, 1.0):
        lappet = build_sculpted_limb(
            f"{prefix}_lappet_{sx}",
            [
                (sx * 0.105 * s, head_y + 0.015 * s, head_base_z + 0.095 * s),
                (sx * 0.125 * s, head_y - 0.008 * s, head_base_z - 0.030 * s),
                (sx * 0.128 * s, head_y - 0.048 * s, head_base_z - 0.145 * s),
                (sx * 0.122 * s, head_y - 0.072 * s, head_base_z - 0.235 * s),
            ],
            [
                (0.040 * s, 0.024 * s),
                (0.044 * s, 0.022 * s),
                (0.042 * s, 0.020 * s),
                (0.032 * s, 0.016 * s),
            ],
            segments=10,
            mat=mats["cobalt"],
        )
        parts.append(lappet)
        # Gold bands wrapping front lappets cleanly
        for idx, (ly_off, lz_off) in enumerate(((0.002, 0.035), (-0.018, -0.045), (-0.044, -0.125), (-0.066, -0.200))):
            parts.append(make_beveled_box(
                f"{prefix}_lap_g_{sx}_{idx}",
                (0.088 * s, 0.048 * s, 0.017 * s),
                (sx * 0.124 * s, head_y + ly_off * s, head_base_z + lz_off * s),
                bevel=0.004 * s,
                segments=1,
                mat=mats["gold"],
            ))

    # 5. Rear braided nemes queue resting flush against dorsal pillar/back
    parts.append(build_sculpted_limb(
        f"{prefix}_nemes_tail",
        [
            (0.0, head_y + 0.135 * s, head_base_z + 0.01 * s),
            (0.0, head_y + 0.148 * s, head_base_z - 0.12 * s),
            (0.0, head_y + 0.135 * s, head_base_z - 0.25 * s),
        ],
        [(0.056 * s, 0.034 * s), (0.040 * s, 0.028 * s), (0.024 * s, 0.020 * s)],
        segments=10,
        mat=mats["gold"],
    ))


def build_egy_colossus(side: str = "l") -> bpy.types.Object:
    mats = egy_materials()
    parts: list[bpy.types.Object] = []
    prefix = f"egy_col_{side}"
    scepter_side = -1.0 if side == "l" else 1.0

    # 1. Stepped sandstone base plinth & footrest (z = 0.0 - 0.26 m)
    parts.append(make_beveled_box(f"{prefix}_plinth_a", (1.22, 1.48, 0.14), (0.0, 0.02, 0.07), bevel=0.020, mat=mats["sandstone_dark"]))
    parts.append(make_beveled_box(f"{prefix}_plinth_b", (1.08, 1.32, 0.12), (0.0, 0.04, 0.20), bevel=0.016, mat=mats["sandstone"]))

    # 2. Block throne seat (z = 0.26 - 1.16 m) + dorsal back-pillar
    parts.append(make_beveled_box(f"{prefix}_throne", (0.98, 0.90, 0.90), (0.0, 0.22, 0.71), bevel=0.022, mat=mats["sandstone"]))
    parts.append(make_beveled_box(f"{prefix}_throne_cushion", (0.90, 0.84, 0.07), (0.0, 0.21, 1.185), bevel=0.016, mat=mats["sandstone_dark"]))
    parts.append(make_beveled_box(f"{prefix}_back_pillar", (0.58, 0.24, 2.24), (0.0, 0.56, 1.38), bevel=0.020, mat=mats["sandstone_dark"]))

    # Recessed geometric lotus-papyrus side relief panels on throne flanks
    for sx in (-1.0, 1.0):
        px = sx * 0.495
        parts.append(make_beveled_box(f"{prefix}_tpanel_{sx}", (0.04, 0.64, 0.62), (px, 0.22, 0.71), bevel=0.008, mat=mats["lapis"]))
        parts.append(make_beveled_box(f"{prefix}_tframe_t_{sx}", (0.055, 0.70, 0.055), (px, 0.22, 1.02), bevel=0.006, mat=mats["gold"]))
        parts.append(make_beveled_box(f"{prefix}_tframe_b_{sx}", (0.055, 0.70, 0.055), (px, 0.22, 0.40), bevel=0.006, mat=mats["gold"]))
        parts.append(make_extruded_polygon(
            f"{prefix}_trel_{sx}",
            [(0.0, 0.0), (0.14, 0.20), (0.0, 0.40), (-0.14, 0.20)],
            0.05,
            (px, 0.22, 0.51),
            mat=mats["turquoise"],
            bevel=0.006,
        ))
        parts[-1].rotation_euler.z = math.pi * 0.5

    # 3. Seated royal legs, calves, sculpted knee caps & feet flush on footrest
    for sx in (-1.0, 1.0):
        parts.append(build_sculpted_limb(
            f"{prefix}_thigh_{sx}",
            [(sx * 0.19, 0.28, 1.25), (sx * 0.19, -0.02, 1.22), (sx * 0.19, -0.28, 1.18)],
            [(0.145, 0.145), (0.132, 0.128), (0.112, 0.110)],
            segments=14,
            mat=mats["statue_stone"],
        ))
        # Seamless rounded knee cap joining thigh and shin with zero step gap
        bm_k = bmesh.new()
        bmesh.ops.create_uvsphere(bm_k, u_segments=12, v_segments=10, radius=1.0)
        for v in bm_k.verts:
            v.co.x *= 0.112
            v.co.y *= 0.116
            v.co.z *= 0.112
        bmesh.ops.recalc_face_normals(bm_k, faces=bm_k.faces)
        m_k = bpy.data.meshes.new(f"{prefix}_knee_{sx}")
        bm_k.to_mesh(m_k)
        bm_k.free()
        k_obj = bpy.data.objects.new(f"{prefix}_knee_{sx}", m_k)
        k_obj.location = (sx * 0.19, -0.285, 1.18)
        bpy.context.scene.collection.objects.link(k_obj)
        k_obj.data.materials.append(mats["statue_stone"])
        set_smooth(k_obj, 62.0)
        parts.append(k_obj)

        parts.append(build_sculpted_limb(
            f"{prefix}_shin_{sx}",
            [(sx * 0.19, -0.285, 1.18), (sx * 0.19, -0.315, 0.78), (sx * 0.19, -0.30, 0.34)],
            [(0.108, 0.108), (0.092, 0.100), (0.068, 0.072)],
            segments=14,
            mat=mats["statue_stone"],
        ))
        parts.append(make_beveled_box(f"{prefix}_foot_{sx}", (0.145, 0.28, 0.095), (sx * 0.19, -0.39, 0.307), bevel=0.022, mat=mats["statue_stone"]))
        for ti, tx in enumerate((-0.048, -0.016, 0.016, 0.048)):
            parts.append(make_beveled_box(f"{prefix}_toe_{sx}_{ti}", (0.028, 0.065, 0.045), (sx * 0.19 + tx, -0.535, 0.284), bevel=0.010, mat=mats["statue_stone"]))

    # 4. Pleated royal kilt with gold belt & central front apron
    kilt = build_draped_kilt_or_robe(
        f"{prefix}_kilt",
        [(1.06, 0.36, 0.44), (1.24, 0.34, 0.36), (1.38, 0.28, 0.24)],
        pleats=16,
        pleat_depth=0.014,
        mat=mats["sandstone_dark"],
    )
    kilt.location = (0.0, 0.14, 0.0)
    parts.append(kilt)
    parts.append(make_beveled_box(f"{prefix}_belt", (0.56, 0.38, 0.085), (0.0, 0.20, 1.40), bevel=0.020, mat=mats["gold"]))
    parts.append(make_beveled_box(f"{prefix}_apron", (0.18, 0.10, 0.38), (0.0, -0.26, 1.04), bevel=0.014, mat=mats["gold"]))
    parts.append(make_beveled_box(f"{prefix}_apron_inlay", (0.11, 0.11, 0.32), (0.0, -0.265, 1.04), bevel=0.008, mat=mats["turquoise"]))

    # 5. Sculpted regal torso & broad shoulders (z = 1.38 - 2.13 m)
    parts.append(build_sculpted_limb(
        f"{prefix}_torso",
        [(0.0, 0.22, 1.38), (0.0, 0.21, 1.62), (0.0, 0.20, 1.88), (0.0, 0.20, 2.02), (0.0, 0.20, 2.12)],
        [(0.24, 0.18), (0.27, 0.19), (0.35, 0.20), (0.31, 0.18), (0.14, 0.13)],
        segments=20,
        mat=mats["statue_stone"],
    ))

    # 6. Snug sculpted usekh collar hugging OUTSIDE clavicles & upper chest (all 4 bands 100% visible!)
    collar_bands = [
        ([(0.105, 2.150), (0.198, 2.095), (0.188, 2.068), (0.098, 2.122)], mats["turquoise"]),
        ([(0.188, 2.092), (0.268, 2.032), (0.258, 2.005), (0.178, 2.065)], mats["gold"]),
        ([(0.258, 2.030), (0.330, 1.968), (0.320, 1.940), (0.248, 2.002)], mats["cobalt"]),
        ([(0.320, 1.966), (0.382, 1.902), (0.368, 1.874), (0.310, 1.938)], mats["ochre"]),
    ]
    for ci, (cprof, cmat) in enumerate(collar_bands):
        band = revolve_profile(f"{prefix}_collar_{ci}", cprof, segments=26, mat=cmat)
        band.scale.y = 0.88
        band.location = (0.0, 0.175, 0.0)
        parts.append(band)

    # 7. Muscular arms blended smoothly into shoulders & sculpted hands resting flat on knees
    for sx in (-1.0, 1.0):
        # Smooth deltoid bridge tucked into upper torso (zero protruding toy-ball seam)
        mesh_sh = bpy.data.meshes.new(f"{prefix}_deltoid_{sx}")
        bm_sh = bmesh.new()
        bmesh.ops.create_uvsphere(bm_sh, u_segments=14, v_segments=10, radius=1.0)
        for v in bm_sh.verts:
            v.co.x *= 0.118
            v.co.y *= 0.130
            v.co.z *= 0.140
        bmesh.ops.recalc_face_normals(bm_sh, faces=bm_sh.faces)
        bm_sh.to_mesh(mesh_sh)
        bm_sh.free()
        sh_obj = bpy.data.objects.new(f"{prefix}_deltoid_{sx}", mesh_sh)
        sh_obj.location = (sx * 0.305, 0.20, 1.93)
        bpy.context.scene.collection.objects.link(sh_obj)
        sh_obj.data.materials.append(mats["statue_stone"])
        set_smooth(sh_obj, 62.0)
        parts.append(sh_obj)

        parts.append(build_sculpted_limb(
            f"{prefix}_arm_{sx}",
            [
                (sx * 0.305, 0.20, 1.94),
                (sx * 0.37, 0.16, 1.64),
                (sx * 0.355, 0.08, 1.38),
                (sx * 0.275, -0.10, 1.32),
                (sx * 0.20, -0.22, 1.31),
            ],
            [(0.115, 0.115), (0.095, 0.096), (0.088, 0.088), (0.072, 0.072), (0.056, 0.054)],
            segments=12,
            mat=mats["statue_stone"],
        ))
        cuff = revolve_profile(
            f"{prefix}_cuff_{sx}",
            [(0.058, 0.0), (0.074, 0.01), (0.074, 0.055), (0.058, 0.065)],
            segments=14,
            mat=mats["gold"],
        )
        cuff.rotation_euler.x = math.pi * 0.5
        cuff.location = (sx * 0.22, -0.16, 1.31)
        parts.append(cuff)

        hand_pose = "grip" if sx == scepter_side else "flat"
        hand = build_human_hand(f"{prefix}_hand_{sx}", side=sx, pose=hand_pose, scale=1.22, mat=mats["statue_stone"])
        hand.location = (sx * 0.195, -0.23, 1.325)
        parts.append(hand)

    # Outer ceremonial lotus-topped gold staff resting vertically on plinth beside knee
    stx = scepter_side * 0.24
    parts.append(build_sculpted_limb(
        f"{prefix}_staff",
        [(stx, -0.34, 0.26), (stx, -0.34, 1.32), (stx, -0.34, 1.98)],
        [(0.022, 0.022), (0.020, 0.020), (0.026, 0.026)],
        segments=10,
        mat=mats["gold"],
    ))
    parts.append(revolve_profile(
        f"{prefix}_staff_lotus",
        [(0.022, 1.96), (0.065, 2.02), (0.088, 2.11), (0.055, 2.14), (0.0, 2.10)],
        segments=14,
        mat=mats["turquoise"],
    ))
    parts[-1].location = (stx, -0.34, 0.0)

    # 8. Sculpted regal head (100% visible!), almond eyes, seamless chin beard, & arched nemes headdress
    head_h = 0.36
    head_base_z = 2.18
    head_y = 0.20
    head = build_human_head(f"{prefix}_head", head_h=head_h, mat=mats["statue_stone"], with_neck=True)
    head.location = (0.0, head_y, head_base_z)
    parts.append(head)
    _add_royal_face_features(parts, head_base_z=head_base_z, head_y=head_y, head_h=head_h, mats=mats, prefix=prefix)

    # Seamless braided royal chin beard joining chin (z=2.19) directly down to chest collar (z=1.96)
    parts.append(build_sculpted_limb(
        f"{prefix}_beard",
        [(0.0, head_y - 0.105, head_base_z + 0.03), (0.0, head_y - 0.125, head_base_z - 0.09), (0.0, head_y - 0.135, head_base_z - 0.22)],
        [(0.032, 0.030), (0.028, 0.026), (0.036, 0.032)],
        segments=10,
        mat=mats["gold"],
    ))

    _add_nemes_headdress(parts, head_base_z=head_base_z, head_y=head_y, head_h=head_h, mats=mats, prefix=prefix)

    joined = join_objects(parts, f"egy_colossus_{side}")
    cur_h = max(0.01, joined.dimensions.z)
    if abs(cur_h - 2.80) > 0.02:
        sc = 2.80 / cur_h
        joined.scale = (sc, sc, sc)
        bpy.ops.object.select_all(action="DESELECT")
        joined.select_set(True)
        bpy.context.view_layer.objects.active = joined
        bpy.ops.object.transform_apply(scale=True)
    return joined


def main(sides: tuple[str, ...] = ("l", "r")) -> None:
    ensure_dirs()
    for side in sides:
        aid = f"egy_colossus_{side}"
        bpy.ops.wm.read_factory_settings(use_empty=True)
        obj = build_egy_colossus(side)
        meta = export_asset_pipeline(
            obj,
            asset_id=aid,
            theme_id="egyptian-temple",
            asset_class="hero",
            glb_out_dir=GLB_OUT_DIR,
            proof_out_dir=PROOF_OUT_DIR,
            bake_maps=True,
            closeup_target_offset=(0.0, 0.0, 0.88),
            samples=16,
            reference_notes=[
                "Seated royal colossus proportions follow calm front-facing sandstone throne canon.",
                "Block throne with dorsal back-pillar frames sculpted geometric lotus side panels.",
                "Arched lapis-and-gold nemes headdress frames unobstructed sculpted face and almond eyes.",
                "Snug conical multi-band usekh collar hugs neck and shoulders cleanly with zero gaps.",
                "Mirrored outer lotus staff distinguishes left/right guardian pair harmoniously.",
            ],
        )
        print(f"{aid.upper()}_DONE", meta)


if __name__ == "__main__":
    main()
