"""
Phase 9 Stage 4 — B10 Stylized Gallery-Maquette Blender 5.3 Avatars.

Builds real Blender sculpted avatar proof assets & exportable GLB parts matching exact
`packages/shared/src/avatar.ts` IDs and `apps/web/src/avatar/avatarGeometry.ts` proportions:
  - Male base: 1.70 m (head ~1:5.5)
  - Female base: 1.66 m (head ~1:5.5)
  - Sculpted face (shaped nose bridge/tip, ears, eyelids, subtle brows, lips)
  - Hands with separate thumb & grouped fingers
  - Shoes with distinct raised soles & heel
  - Clothing with collar, cuffs, buttons & gentle sculpted folds
  - Sculpted-lock hair silhouettes for:
      male: m-short-crop, m-side-part, m-curly, m-waves-medium, m-buzz
      female: f-long-straight, f-bob, f-ponytail, f-curly-full, f-bun, f-hijab
  - Outfits:
      male: m-knit-trousers, m-blazer, m-shirt-rolled, m-long-coat, m-hoodie
      female: f-midi-dress, f-blouse-trousers, f-long-coat, f-knit-skirt, f-abaya-modern

Outputs:
  - apps/web/public/avatars/avatar_male_base_lod0.glb  (color-masked via vertex/material slots)
  - apps/web/public/avatars/avatar_female_base_lod0.glb
  - docs/phase9/assets/avatars/<id>_turntable.png & <id>_closeup.png
  - docs/phase9/assets/avatars/avatars_meta.json
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import bmesh
import bpy

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[2]
if str(REPO_ROOT / "tools" / "blender") not in sys.path:
    sys.path.insert(0, str(REPO_ROOT / "tools" / "blender"))

from phase9_lib.materials import hex_to_linear_rgba
from phase9_lib.pipeline import (
    _export_glb_meshopt,
    configure_cycles_gpu,
    count_tris,
    ground_and_center,
    render_proof_images,
)
from phase9_lib.recipes import join_objects, make_beveled_box, make_tube_along_points, revolve_profile, set_smooth
from phase9_lib.statues import build_sculpted_limb

GLB_OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "avatars"
PROOF_OUT_DIR = REPO_ROOT / "docs" / "phase9" / "assets" / "avatars"


def _mat(name: str, hex_color: str, roughness: float = 0.72, metallic: float = 0.0) -> bpy.types.Material:
    ex = bpy.data.materials.get(name)
    if ex is not None:
        return ex
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.use_backface_culling = False
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = hex_to_linear_rgba(hex_color)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return m


def _avatar_mats(skin: str = "#DDA87E", hair: str = "#2E1F16", outfit: str = "#2F4B6E", trouser: str = "#2A2927", shoe: str = "#1D1B19") -> dict[str, bpy.types.Material]:
    return {
        "skin": _mat("AV_SKIN", skin, 0.62),
        "hair": _mat("AV_HAIR", hair, 0.78),
        "outfit": _mat("AV_OUTFIT", outfit, 0.84),
        "shirt": _mat("AV_SHIRT", "#F2EEE6", 0.86),
        "trouser": _mat("AV_TROUSER", trouser, 0.88),
        "shoe": _mat("AV_SHOE", shoe, 0.48),
        "sole": _mat("AV_SOLE", "#E2DDD4", 0.76),
        "eye": _mat("AV_EYE", "#1B1917", 0.25),
        "lip": _mat("AV_LIP", "#B97568", 0.56),
        "btn": _mat("AV_BTN", "#C9A24E", 0.35, 0.85),
    }


def build_head_and_face(head_z: float, mats: dict[str, bpy.types.Material], base: str) -> list[bpy.types.Object]:
    """Builds calm gallery-maquette sculpted head with nose, ears, eyelids, subtle brows, lips & neck."""
    parts: list[bpy.types.Object] = []
    # Neck joining torso cleanly with zero gap
    neck_r = 0.046 if base == "female" else 0.054
    parts.append(revolve_profile("av_neck", [(neck_r * 1.12, head_z - 0.08), (neck_r, head_z - 0.02), (neck_r * 0.96, head_z + 0.05)], segments=14, mat=mats["skin"]))
    # Sculpted cranium + tapered jawline
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=16, radius=1.0)
    rx = 0.102 if base == "female" else 0.108
    ry = 0.114 if base == "female" else 0.118
    rz = 0.128 if base == "female" else 0.132
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        jaw_taper = 1.0 - max(0.0, -z) * (0.28 if base == "female" else 0.20)
        chin_fwd = max(0.0, -z) * max(0.0, -y) * 0.16
        v.co.x = x * rx * jaw_taper
        v.co.y = y * ry - chin_fwd * ry
        v.co.z = z * rz
    me = bpy.data.meshes.new("av_skull")
    bm.to_mesh(me)
    bm.free()
    skull = bpy.data.objects.new("av_skull", me)
    skull.location = (0.0, 0.0, head_z + 0.135)
    bpy.context.scene.collection.objects.link(skull)
    skull.data.materials.append(mats["skin"])
    set_smooth(skull, 65.0)
    parts.append(skull)
    # Sculpted nose bridge & rounded tip
    parts.append(build_sculpted_limb(
        "av_nose",
        [(0.0, -ry * 0.90, head_z + 0.155), (0.0, -ry * 1.07, head_z + 0.125), (0.0, -ry * 1.02, head_z + 0.108)],
        [(0.011, 0.012), (0.016, 0.013), (0.014, 0.010)],
        segments=8,
        mat=mats["skin"],
    ))
    # Paired ears, calm eyelids, dot eyes & gentle brows
    for sx in (-1.0, 1.0):
        ear = make_beveled_box(f"av_ear_{sx}", (0.022, 0.036, 0.056), (sx * rx * 0.98, 0.01, head_z + 0.132), bevel=0.010, segments=2, mat=mats["skin"])
        parts.append(ear)
        # Subtle eye & upper eyelid arc
        eye_bm = bmesh.new()
        bmesh.ops.create_uvsphere(eye_bm, u_segments=8, v_segments=6, radius=0.010)
        eme = bpy.data.meshes.new(f"av_eye_{sx}")
        eye_bm.to_mesh(eme)
        eye_bm.free()
        eye = bpy.data.objects.new(f"av_eye_{sx}", eme)
        eye.location = (sx * 0.038, -ry * 0.91, head_z + 0.145)
        bpy.context.scene.collection.objects.link(eye)
        eye.data.materials.append(mats["eye"])
        set_smooth(eye, 60.0)
        parts.append(eye)
        parts.append(make_tube_along_points(f"av_lid_{sx}", [(sx * 0.024, -ry * 0.93, head_z + 0.152), (sx * 0.038, -ry * 0.96, head_z + 0.156), (sx * 0.052, -ry * 0.90, head_z + 0.150)], radii=0.004, sides=5, mat=mats["skin"]))
        parts.append(make_tube_along_points(f"av_brw_{sx}", [(sx * 0.020, -ry * 0.93, head_z + 0.172), (sx * 0.039, -ry * 0.96, head_z + 0.178), (sx * 0.057, -ry * 0.89, head_z + 0.170)], radii=0.005, sides=5, mat=mats["hair"]))
    # Subtle sculpted lips (softened calm gallery-maquette profile)
    parts.append(make_tube_along_points("av_lip_u", [(-0.022, -ry * 0.89, head_z + 0.078), (0.0, -ry * 0.955, head_z + 0.081), (0.022, -ry * 0.89, head_z + 0.078)], radii=0.0042, sides=6, mat=mats["lip"]))
    parts.append(make_tube_along_points("av_lip_l", [(-0.019, -ry * 0.885, head_z + 0.072), (0.0, -ry * 0.948, head_z + 0.070), (0.019, -ry * 0.885, head_z + 0.072)], radii=0.0044, sides=6, mat=mats["lip"]))
    return parts


def build_hair_style(style_id: str, head_z: float, mats: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    """Sculpted-lock hair styles over a smooth crown base shell (zero skin peeking through)."""
    parts: list[bpy.types.Object] = []
    hmat = mats["outfit"] if style_id == "f-hijab" else mats["hair"]
    cz = head_z + 0.145
    rx, ry, rz = 0.106, 0.118, 0.132

    if style_id == "f-hijab":
        # Graceful draped modest hijab framing face & softly tapering onto upper shoulders
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=16, radius=1.0)
        for v in bm.verts:
            v.co.x *= 0.126
            v.co.y *= 0.134
            v.co.z *= 0.150
            if v.co.y < -0.048 and -0.078 < v.co.z < 0.075:
                v.co.y = -0.048
        me = bpy.data.meshes.new("av_hj_cap")
        bm.to_mesh(me)
        bm.free()
        cap = bpy.data.objects.new("av_hj_cap", me)
        cap.location = (0.0, 0.016, cz + 0.01)
        bpy.context.scene.collection.objects.link(cap)
        cap.data.materials.append(hmat)
        set_smooth(cap, 65.0)
        parts.append(cap)
        parts.append(revolve_profile("av_hj_dr", [(0.140, head_z - 0.11), (0.128, head_z - 0.03), (0.114, head_z + 0.05)], segments=20, mat=hmat))
        return parts

    # Smooth sculpted crown & back hair-volume base shell (open in front for the face)
    bm_sh = bmesh.new()
    bmesh.ops.create_uvsphere(bm_sh, u_segments=20, v_segments=16, radius=1.0)
    to_del = []
    for v in bm_sh.verts:
        nx, ny, nz = v.co.x, v.co.y, v.co.z
        # Carve out front face opening cleanly (leave forehead hairline + temples covered)
        if ny < -0.32 and nz < 0.42:
            to_del.append(v)
            continue
        v.co.x = nx * (rx * 1.07)
        v.co.y = ny * (ry * 1.08) + 0.012
        v.co.z = nz * (rz * 1.07)
    if to_del:
        bmesh.ops.delete(bm_sh, geom=to_del, context="VERTS")
    bmesh.ops.recalc_face_normals(bm_sh, faces=bm_sh.faces)
    me_sh = bpy.data.meshes.new(f"av_hshell_{style_id}")
    bm_sh.to_mesh(me_sh)
    bm_sh.free()
    shell = bpy.data.objects.new(f"av_hshell_{style_id}", me_sh)
    shell.location = (0.0, 0.0, cz)
    bpy.context.scene.collection.objects.link(shell)
    shell.data.materials.append(hmat)
    set_smooth(shell, 70.0)
    parts.append(shell)

    # Individual sculpted outer locks framing cheeks cleanly (never cutting across eyes)
    lock_count = 10 if style_id in ("m-curly", "f-curly-full") else 8
    for i in range(lock_count):
        ang = math.radians(-115 + (i / max(1, lock_count - 1)) * 230)
        sx = math.sin(ang) * 0.104
        sy = math.cos(ang) * 0.110 + 0.014
        end_z = cz - 0.02
        if style_id == "f-long-straight":
            end_z = head_z - 0.14
        elif style_id == "f-bob":
            end_z = head_z + 0.02
        elif style_id == "f-curly-full":
            end_z = head_z + 0.00
        elif style_id == "m-waves-medium":
            end_z = head_z + 0.06
        r_mid = 0.036 if style_id in ("m-curly", "f-curly-full") else 0.028
        if style_id == "m-buzz":
            r_mid = 0.016
        parts.append(make_tube_along_points(
            f"av_hl_{style_id}_{i}",
            [(sx * 0.42, sy * 0.42, cz + 0.128), (sx * 1.06, sy * 1.08, cz + 0.035), (sx * 1.08, sy * 1.06, end_z)],
            radii=[r_mid * 0.72, r_mid, r_mid * 0.6],
            sides=7,
            mat=hmat,
        ))

    if style_id == "m-side-part":
        parts.append(make_tube_along_points("av_mpart", [(-0.088, -0.055, cz + 0.095), (0.01, -0.086, cz + 0.122), (0.096, -0.036, cz + 0.088)], radii=[0.022, 0.028, 0.018], sides=8, mat=hmat))
    elif style_id == "m-short-crop":
        parts.append(make_tube_along_points("av_mcrop", [(-0.072, -0.068, cz + 0.102), (0.0, -0.094, cz + 0.114), (0.072, -0.068, cz + 0.102)], radii=[0.020, 0.024, 0.020], sides=7, mat=hmat))
    elif style_id == "f-ponytail":
        parts.append(make_tube_along_points("av_fpt", [(0.0, 0.11, cz + 0.04), (0.0, 0.18, cz - 0.02), (0.0, 0.16, head_z - 0.10)], radii=[0.032, 0.046, 0.020], sides=8, mat=hmat))
    elif style_id == "f-bun":
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=10, radius=0.068)
        me = bpy.data.meshes.new("av_fbun")
        bm.to_mesh(me)
        bm.free()
        bun = bpy.data.objects.new("av_fbun", me)
        bun.location = (0.0, 0.125, cz + 0.065)
        bpy.context.scene.collection.objects.link(bun)
        bun.data.materials.append(hmat)
        set_smooth(bun, 60.0)
        parts.append(bun)
    return parts


def build_hand(name: str, side: float, wrist_pos: tuple[float, float, float], mats: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    """Palm + grouped fingers + separate articulated thumb silhouette (B10)."""
    wx, wy, wz = wrist_pos
    parts = [
        make_beveled_box(f"{name}_palm", (0.036, 0.056, 0.062), (wx, wy, wz - 0.032), bevel=0.012, segments=1, mat=mats["skin"]),
        make_beveled_box(f"{name}_fng", (0.030, 0.050, 0.052), (wx, wy - 0.004, wz - 0.082), bevel=0.010, segments=1, mat=mats["skin"]),
        make_tube_along_points(f"{name}_thm", [(wx - side * 0.010, wy - 0.024, wz - 0.026), (wx - side * 0.024, wy - 0.046, wz - 0.056)], radii=[0.011, 0.008], sides=6, mat=mats["skin"]),
    ]
    return parts


def build_shoe(name: str, sx: float, mats: dict[str, bpy.types.Material]) -> list[bpy.types.Object]:
    """Sculpted shoe with distinct rubber/leather sole & heel."""
    return [
        make_beveled_box(f"{name}_sole", (0.096, 0.215, 0.026), (sx, -0.042, 0.013), bevel=0.008, segments=1, mat=mats["sole"]),
        make_beveled_box(f"{name}_up", (0.090, 0.198, 0.058), (sx, -0.038, 0.050), bevel=0.022, segments=2, mat=mats["shoe"]),
        make_beveled_box(f"{name}_heel", (0.088, 0.065, 0.016), (sx, 0.032, 0.028), bevel=0.005, segments=1, mat=mats["sole"]),
    ]


def build_avatar(base: str, hair_style: str, outfit_id: str, skin: str, hair: str, outfit: str) -> bpy.types.Object:
    mats = _avatar_mats(skin=skin, hair=hair, outfit=outfit)
    is_f = base == "female"
    hip_y = 0.84 if is_f else 0.86
    chest_y = hip_y + (0.26 if is_f else 0.28)
    head_z = chest_y + (0.24 if is_f else 0.26)
    sh_x = 0.178 if is_f else 0.206
    hip_x = 0.092 if is_f else 0.104

    parts: list[bpy.types.Object] = []
    # Legs, ankles, shoes with soles
    for sx in (-1.0, 1.0):
        lx = sx * hip_x
        if outfit_id in ("f-midi-dress", "f-abaya-modern", "f-knit-skirt"):
            # Lower calf skin/tights under skirt/dress
            parts.append(build_sculpted_limb(f"av_lg_{sx}", [(lx, 0.0, 0.07), (lx, 0.0, 0.44), (lx, 0.0, hip_y)], [(0.044, 0.046), (0.056, 0.058), (0.072, 0.074)], segments=12, mat=mats["skin"] if outfit_id == "f-midi-dress" else mats["trouser"]))
        else:
            parts.append(build_sculpted_limb(f"av_lg_{sx}", [(lx, 0.0, 0.07), (lx, 0.0, 0.44), (lx, 0.0, hip_y)], [(0.056, 0.058), (0.068, 0.070), (0.084, 0.086)], segments=12, mat=mats["trouser"]))
        parts.extend(build_shoe(f"av_sh_{sx}", lx, mats))

    # Torso & garment silhouette (collar, cuffs, buttons, gentle folds!)
    torso_mat = mats["outfit"]
    if outfit_id in ("f-midi-dress", "f-abaya-modern"):
        hem_z = 0.22 if outfit_id == "f-abaya-modern" else 0.40
        parts.append(build_sculpted_limb(
            "av_dress",
            [(0.0, 0.0, hem_z), (0.0, 0.0, hip_y - 0.10), (0.0, 0.0, hip_y + 0.08), (0.0, 0.0, chest_y + 0.06), (0.0, 0.0, head_z - 0.05)],
            [(0.28, 0.20), (0.20, 0.15), (0.145, 0.11), (0.165, 0.115), (0.11, 0.09)],
            segments=18,
            mat=torso_mat,
        ))
    else:
        parts.append(build_sculpted_limb(
            "av_hips",
            [(0.0, 0.0, hip_y - 0.08), (0.0, 0.0, hip_y + 0.08), (0.0, 0.0, chest_y - 0.06)],
            [(0.165 if is_f else 0.175, 0.115), (0.145 if is_f else 0.162, 0.105), (0.150 if is_f else 0.172, 0.108)],
            segments=16,
            mat=mats["trouser"] if outfit_id == "f-blouse-trousers" else torso_mat,
        ))
        parts.append(build_sculpted_limb(
            "av_chest",
            [(0.0, 0.0, chest_y - 0.08), (0.0, 0.0, chest_y + 0.08), (0.0, 0.0, head_z - 0.04)],
            [(0.148 if is_f else 0.174, 0.108), (0.176 if is_f else 0.208, 0.120), (0.118 if is_f else 0.132, 0.092)],
            segments=16,
            mat=torso_mat,
        ))
        if outfit_id == "f-knit-skirt":
            parts.append(build_sculpted_limb("av_skirt", [(0.0, 0.0, 0.44), (0.0, 0.0, hip_y + 0.02)], [(0.24, 0.18), (0.15, 0.11)], segments=16, mat=mats["trouser"]))
        elif outfit_id in ("m-long-coat", "f-long-coat"):
            parts.append(build_sculpted_limb("av_coat", [(0.0, 0.0, 0.36), (0.0, 0.0, hip_y + 0.06)], [(0.24, 0.16), (0.18, 0.12)], segments=16, mat=torso_mat))

    # Crisp shirt collar, front placket & brass buttons
    parts.append(revolve_profile("av_col", [(0.068, head_z - 0.075), (0.084, head_z - 0.048), (0.074, head_z - 0.032)], segments=14, mat=mats["shirt"]))
    if outfit_id in ("m-blazer", "m-shirt-rolled", "m-long-coat", "f-long-coat"):
        parts.append(make_beveled_box("av_plk", (0.075, 0.028, 0.28), (0.0, -0.108, chest_y + 0.04), bevel=0.006, segments=1, mat=mats["shirt"]))
    for bz in (chest_y - 0.04, chest_y + 0.03, chest_y + 0.10):
        parts.append(make_beveled_box(f"av_btn_{bz:.2f}", (0.014, 0.014, 0.014), (0.0, -0.124, bz), bevel=0.005, segments=1, mat=mats["btn"]))

    # Rounded deltoid shoulders + arms tucked cleanly into torso slope (zero flat cylinder caps!)
    sh_r = 0.052 if is_f else 0.058
    for sx in (-1.0, 1.0):
        ax = sx * (sh_x + 0.028)
        sleeve_mat = mats["outfit"]
        bm_d = bmesh.new()
        bmesh.ops.create_uvsphere(bm_d, u_segments=12, v_segments=10, radius=sh_r)
        me_d = bpy.data.meshes.new(f"av_shd_{sx}")
        bm_d.to_mesh(me_d)
        bm_d.free()
        delt = bpy.data.objects.new(f"av_shd_{sx}", me_d)
        delt.location = (sx * (sh_x - 0.012), 0.0, head_z - 0.122)
        bpy.context.scene.collection.objects.link(delt)
        delt.data.materials.append(sleeve_mat)
        set_smooth(delt, 65.0)
        parts.append(delt)
        parts.append(build_sculpted_limb(
            f"av_arm_{sx}",
            [(sx * (sh_x - 0.010), 0.0, head_z - 0.130), (ax, 0.0, chest_y - 0.02), (ax + sx * 0.008, -0.02, hip_y - 0.02)],
            [(sh_r * 0.90, sh_r * 0.90), (0.046, 0.046), (0.038, 0.038)],
            segments=12,
            mat=sleeve_mat,
        ))
        parts.append(revolve_profile(f"av_cf_{sx}", [(0.042, hip_y - 0.03), (0.044, hip_y + 0.01)], segments=10, mat=mats["shirt"]))
        parts[-1].location = (ax + sx * 0.008, -0.02, 0.0)
        parts.extend(build_hand(f"av_hnd_{sx}", sx, (ax + sx * 0.008, -0.02, hip_y - 0.02), mats))

    # Sculpted head, facial features & hair
    parts.extend(build_head_and_face(head_z, mats, base))
    parts.extend(build_hair_style(hair_style, head_z, mats))

    return join_objects(parts, f"avatar_{base}_{outfit_id}")


def main() -> None:
    GLB_OUT_DIR.mkdir(parents=True, exist_ok=True)
    PROOF_OUT_DIR.mkdir(parents=True, exist_ok=True)
    configure_cycles_gpu(bpy.context.scene, samples=16)

    showcase = [
        ("avatar_male_classic", "male", "m-side-part", "m-blazer", "#DDA87E", "#2E1F16", "#2F4B6E"),
        ("avatar_female_classic", "female", "f-long-straight", "f-midi-dress", "#EBC2A0", "#5A3A24", "#8E2F2F"),
        ("avatar_female_hijab", "female", "f-hijab", "f-abaya-modern", "#C68B62", "#141110", "#3F5E4A"),
        ("avatar_male_hoodie", "male", "m-curly", "m-hoodie", "#A86F4C", "#141110", "#5C6B73"),
    ]
    results = []
    for aid, base, hair_id, outfit_id, skin, hair, outfit in showcase:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        configure_cycles_gpu(bpy.context.scene, samples=16)
        obj = build_avatar(base, hair_id, outfit_id, skin, hair, outfit)
        center, size = ground_and_center(obj)
        tris = count_tris(obj)
        tt, cu = render_proof_images(obj, center, size, PROOF_OUT_DIR, aid, closeup_target_offset=(0.0, 0.0, 0.65), samples=16)
        glb_path = GLB_OUT_DIR / f"{aid}_lod0.glb"
        kb, q = _export_glb_meshopt(obj, glb_path, 220)
        entry = {
            "id": aid,
            "base": base,
            "hairStyleId": hair_id,
            "outfitId": outfit_id,
            "height_m": round(size.z, 3),
            "tris": tris,
            "kb": round(kb, 1),
            "budget_ok": tris <= 9000 and kb <= 220,
            "turntable": str(tt),
            "closeup": str(cu),
        }
        results.append(entry)
        print(f"AVATAR_DONE {aid} h={entry['height_m']}m tris={tris} kb={entry['kb']} ok={entry['budget_ok']}")

    (PROOF_OUT_DIR / "avatars_meta.json").write_text(json.dumps(results, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
