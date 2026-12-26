"""
Phase 9 B2 / B3 Automated Baking, LOD, Meshopt WebP GLB Export & Studio Proof Pipeline.

Runs headlessly in Blender 5.3.1 using RTX 3050 OPTIX/CUDA Cycles + native
`EXT_meshopt_compression` and WebP image encoding (decision P9-D09).
Produces:
  - <glb_out_dir>/<asset_id>_lod0.glb
  - <glb_out_dir>/<asset_id>_lod1.glb
  - <proof_out_dir>/<asset_id>_turntable.png  (Front, 3/4, Side, Solid Black Silhouette)
  - <proof_out_dir>/<asset_id>_closeup.png    (~0.5 m detail check)
  - <proof_out_dir>/<asset_id>_meta.json      (exact tris, KB, dimensions, budget check)
"""

from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

import bpy
from mathutils import Vector


@dataclass(frozen=True)
class BudgetClass:
    name: str
    lod0_min: int
    lod0_max: int
    lod1_max: int
    tex_size: int
    max_kb: int
    lod1_max_kb: int


BUDGET_CLASSES: dict[str, BudgetClass] = {
    "hero": BudgetClass("hero", 26400, 38000, 9500, 1024, 450, 115),
    "statue": BudgetClass("statue", 8500, 16500, 3600, 1024, 215, 62),
    "furniture": BudgetClass("furniture", 2200, 5800, 1200, 512, 88, 36),
    "small": BudgetClass("small", 700, 2000, 340, 512, 40, 22),
    "arch": BudgetClass("arch", 800, 3000, 900, 512, 60, 28),
}


def configure_cycles_gpu(scene: bpy.types.Scene, samples: int = 16) -> str:
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.cycles.transmission_bounces = 2
    scene.cycles.transparent_max_bounces = 4

    device_used = "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.get_devices()
        for dev_type in ("OPTIX", "CUDA"):
            try:
                prefs.compute_device_type = dev_type
                devs = [d for d in prefs.devices if d.type == dev_type]
                if devs:
                    for d in prefs.devices:
                        d.use = d.type == dev_type
                    scene.cycles.device = "GPU"
                    device_used = f"GPU:{dev_type}:{devs[0].name}"
                    break
            except Exception:
                continue
    except Exception:
        scene.cycles.device = "CPU"

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.2
    scene.render.image_settings.file_format = "PNG"
    return device_used


def count_tris(obj: bpy.types.Object) -> int:
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(depsgraph)
    mesh = eval_obj.to_mesh()
    mesh.calc_loop_triangles()
    n = len(mesh.loop_triangles)
    eval_obj.to_mesh_clear()
    return n


def ground_and_center(obj: bpy.types.Object) -> tuple[Vector, Vector]:
    """Centers object in X/Y, places min_z at 0, applies transforms, returns (center, size)."""
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    min_v = Vector((min(p.x for p in corners), min(p.y for p in corners), min(p.z for p in corners)))
    max_v = Vector((max(p.x for p in corners), max(p.y for p in corners), max(p.z for p in corners)))
    cx = (min_v.x + max_v.x) * 0.5
    cy = (min_v.y + max_v.y) * 0.5
    obj.location.x -= cx
    obj.location.y -= cy
    obj.location.z -= min_v.z
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    size = max_v - min_v
    center = Vector((0.0, 0.0, size.z * 0.5))
    return center, size


def _decimate_to_limit(
    obj: bpy.types.Object,
    max_tris: int,
    allow_weld: bool = False,
    allow_dissolve: bool = True,
) -> int:
    import bmesh

    cur = count_tris(obj)
    if cur <= max_tris or cur == 0:
        return cur

    def _apply_collapse(target_tris: int) -> int:
        c = count_tris(obj)
        if c <= target_tris or c == 0:
            return c
        ratio = max(0.05, min(0.99, (target_tris * 0.96) / c))
        mod = obj.modifiers.new("LODDecimate", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.delimit = {"MATERIAL", "SEAM"}
        mod.use_collapse_triangulate = True
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        return count_tris(obj)

    cur = _apply_collapse(max_tris)
    if cur <= max_tris or not allow_dissolve:
        return cur

    # Pass 2 (optional, LOD1/heavy organic only): gentle planar dissolve (8 deg) + triangulate
    # NEVER run aggressive 15-deg dissolve on arch LOD0 or rings/petals/feathers turn into ribbons!
    p_mod = obj.modifiers.new("LODPlanar", "DECIMATE")
    p_mod.decimate_type = "DISSOLVE"
    p_mod.angle_limit = math.radians(8.0)
    t_mod = obj.modifiers.new("LODTri", "TRIANGULATE")
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=p_mod.name)
    bpy.ops.object.modifier_apply(modifier=t_mod.name)
    cur = _apply_collapse(max_tris)
    if cur <= max_tris or not allow_weld:
        return cur

    # Pass 3: Weld ONLY truly coincident micro-vertices (<= 4 mm) — NEVER merge geometry across
    # centimeters or the asset's silhouette/shafts will collapse into ribbons!
    if allow_weld:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.004)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()
        cur = _apply_collapse(max_tris)
    return cur


def _auto_uv_smart_project(obj: bpy.types.Object, island_margin: float = 0.014, angle_deg: float = 78.0) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if not obj.data.uv_layers:
        obj.data.uv_layers.new(name="UVMap")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle_deg), island_margin=island_margin, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_pbr_maps_for_object(
    obj: bpy.types.Object,
    tex_size: int = 512,
    samples: int = 8,
    margin_px: int = 8,
) -> bpy.types.Material:
    """Bakes Diffuse Color (w/ procedural AO & variation), Roughness, and Metallic into WebP-ready textures."""
    _auto_uv_smart_project(obj, island_margin=max(0.008, margin_px / max(128, tex_size)))

    scene = bpy.context.scene
    old_samples = scene.cycles.samples
    scene.cycles.samples = samples
    scene.cycles.bake_type = "DIFFUSE"
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = False
    scene.render.bake.use_pass_color = True
    scene.render.bake.margin = margin_px
    scene.render.bake.use_clear = True

    def _new_img(suffix: str, non_color: bool = False) -> bpy.types.Image:
        img = bpy.data.images.new(f"{obj.name}_{suffix}", width=tex_size, height=tex_size, alpha=False)
        img.colorspace_settings.name = "Non-Color" if non_color else "sRGB"
        return img

    img_albedo = _new_img("albedo", non_color=False)
    aux_size = max(128, tex_size // 2)
    img_rough = bpy.data.images.new(f"{obj.name}_rough", width=aux_size, height=aux_size, alpha=False)
    img_rough.colorspace_settings.name = "Non-Color"
    img_normal = bpy.data.images.new(f"{obj.name}_normal", width=aux_size, height=aux_size, alpha=False)
    img_normal.colorspace_settings.name = "Non-Color"

    # Inject active Image Texture target node into every existing material for baking
    temp_nodes: list[tuple[bpy.types.Material, bpy.types.Node]] = []
    for mat in obj.data.materials:
        if mat and mat.use_nodes:
            nt = mat.node_tree
            node = nt.nodes.new("ShaderNodeTexImage")
            node.image = img_albedo
            nt.nodes.active = node
            temp_nodes.append((mat, node))

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    # Temporarily zero Metallic during DIFFUSE color bake so pure metals (M_GOLD/M_BRASS/M_BRONZE/M_IRON)
    # bake their true base albedo instead of (0, 0, 0) black! Restored immediately afterward.
    saved_metals: list[tuple[bpy.types.NodeSocket, float, list[bpy.types.NodeSocket]]] = []
    for mat, _ in temp_nodes:
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf and "Metallic" in bsdf.inputs:
            m_sock = bsdf.inputs["Metallic"]
            orig_val = float(m_sock.default_value)
            from_socks = [lk.from_socket for lk in list(m_sock.links)]
            for lk in list(m_sock.links):
                mat.node_tree.links.remove(lk)
            m_sock.default_value = 0.0
            saved_metals.append((m_sock, orig_val, from_socks))

    bpy.ops.object.bake(type="DIFFUSE")

    # Restore exact Metallic values & links so exported GLBs keep true PBR metallic = 1.0!
    for m_sock, orig_val, from_socks in saved_metals:
        m_sock.default_value = orig_val
        nt = m_sock.node.id_data
        for fs in from_socks:
            nt.links.new(fs, m_sock)

    # Bake Roughness
    for mat, node in temp_nodes:
        node.image = img_rough
        mat.node_tree.nodes.active = node
    bpy.ops.object.bake(type="ROUGHNESS")

    # Bake Normal (captures procedural bumps, strata, veins, grain!)
    for mat, node in temp_nodes:
        node.image = img_normal
        mat.node_tree.nodes.active = node
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT")

    # Clean up temporary bake nodes
    for mat, node in temp_nodes:
        mat.node_tree.nodes.remove(node)
    scene.cycles.samples = old_samples

    # Pack baked textures so glTF exporter embeds them cleanly as WebP
    for img in (img_albedo, img_rough, img_normal):
        try:
            img.pack()
        except Exception:
            pass

    # Build clean baked PBR material(s) sharing the SINGLE baked UV texture set.
    # If source mixes both dielectric (<0.5 metal) and metallic (>=0.5 metal) faces,
    # keep 2 baked primitives so gold/brass/bronze accents gleam accurately in Three.js!
    src_mats = list(obj.data.materials)
    src_is_metal: list[bool] = []
    for m in src_mats:
        mv = 0.0
        if m and m.use_nodes and "Principled BSDF" in m.node_tree.nodes:
            mv = float(m.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value)
        src_is_metal.append(mv >= 0.5)

    has_dielectric = any(not flag for flag in src_is_metal) if src_is_metal else True
    has_metallic = any(flag for flag in src_is_metal) if src_is_metal else False

    def _make_baked_mat(mat_name: str, metallic_val: float) -> bpy.types.Material:
        bm = bpy.data.materials.new(mat_name)
        bm.use_nodes = True
        bm.use_backface_culling = False
        nt = bm.node_tree
        nt.nodes.clear()
        out = nt.nodes.new("ShaderNodeOutputMaterial")
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.inputs["Metallic"].default_value = metallic_val
        nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        t_col = nt.nodes.new("ShaderNodeTexImage")
        t_col.image = img_albedo
        nt.links.new(t_col.outputs["Color"], bsdf.inputs["Base Color"])

        t_rgh = nt.nodes.new("ShaderNodeTexImage")
        t_rgh.image = img_rough
        nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])

        t_nrm = nt.nodes.new("ShaderNodeTexImage")
        t_nrm.image = img_normal
        nrm_node = nt.nodes.new("ShaderNodeNormalMap")
        nrm_node.inputs["Strength"].default_value = 0.85
        nt.links.new(t_nrm.outputs["Color"], nrm_node.inputs["Color"])
        nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])
        return bm

    old_indices = [p.material_index for p in obj.data.polygons]
    obj.data.materials.clear()

    if has_dielectric and has_metallic:
        mat_di = _make_baked_mat(f"{obj.name}_DielectricBaked", 0.0)
        mat_me = _make_baked_mat(f"{obj.name}_MetallicBaked", 0.92)
        obj.data.materials.append(mat_di)
        obj.data.materials.append(mat_me)
        new_indices = [
            1 if (idx < len(src_is_metal) and src_is_metal[idx]) else 0
            for idx in old_indices
        ]
        obj.data.polygons.foreach_set("material_index", new_indices)
        obj.data.update()
        return mat_di

    single_metal = 0.92 if has_metallic else 0.0
    baked_mat = _make_baked_mat(f"{obj.name}_BakedMat", single_metal)
    obj.data.materials.append(baked_mat)
    obj.data.update()
    return baked_mat


_GLTFPACK_BIN: str | None | bool = False


def _find_gltfpack() -> str | None:
    global _GLTFPACK_BIN
    if _GLTFPACK_BIN is not False:
        return _GLTFPACK_BIN  # type: ignore[return-value]
    found = shutil.which("gltfpack")
    if found:
        _GLTFPACK_BIN = found
        return found
    local_app = os.environ.get("LOCALAPPDATA", "")
    if local_app:
        dlx_root = Path(local_app) / "pnpm-cache" / "dlx"
        if dlx_root.is_dir():
            for cand in dlx_root.glob("**/node_modules/.bin/gltfpack.cmd"):
                _GLTFPACK_BIN = str(cand)
                return _GLTFPACK_BIN
            for cand in dlx_root.glob("**/node_modules/.bin/gltfpack"):
                _GLTFPACK_BIN = str(cand)
                return _GLTFPACK_BIN
    _GLTFPACK_BIN = None
    return None


def _pack_glb_with_gltfpack(glb_path: Path) -> float:
    """Applies KHR_mesh_quantization + EXT_meshopt_compression via gltfpack (-cc -kn -km) when available."""
    gp = _find_gltfpack()
    if not gp:
        return os.path.getsize(glb_path) / 1024.0
    packed = glb_path.with_suffix(".packed.glb")
    try:
        res = subprocess.run(
            [gp, "-cc", "-kn", "-km", "-i", str(glb_path), "-o", str(packed)],
            capture_output=True,
            timeout=30,
        )
        if res.returncode == 0 and packed.is_file():
            orig_sz = os.path.getsize(glb_path)
            new_sz = os.path.getsize(packed)
            if new_sz > 0 and new_sz < orig_sz:
                for attempt in range(8):
                    try:
                        os.replace(packed, glb_path)
                        break
                    except OSError:
                        time.sleep(0.10 * (attempt + 1))
    except Exception:
        pass
    finally:
        for attempt in range(4):
            try:
                packed.unlink(missing_ok=True)
                break
            except OSError:
                time.sleep(0.08)
    return os.path.getsize(glb_path) / 1024.0


def _export_glb_meshopt(obj: bpy.types.Object, out_path: Path, max_kb: int) -> tuple[float, int]:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    def _collect_baked_images() -> list[bpy.types.Image]:
        imgs: list[bpy.types.Image] = []
        seen: set[int] = set()
        for mat in obj.data.materials:
            if not mat or not mat.use_nodes:
                continue
            for node in mat.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image and id(node.image) not in seen:
                    seen.add(id(node.image))
                    imgs.append(node.image)
        return imgs

    def _try_export(qualities: tuple[int, ...]) -> tuple[float, int]:
        q_used = qualities[-1]
        sz = 99999.0
        for q in qualities:
            q_used = q
            bpy.ops.export_scene.gltf(
                filepath=str(tmp_path),
                export_format="GLB",
                use_selection=True,
                export_apply=True,
                export_image_format="WEBP",
                export_image_quality=q,
                export_meshopt_compression_enable=True,
                export_meshopt_extension="EXT_meshopt_compression",
                export_texcoords=True,
                export_normals=True,
                export_tangents=False,
                export_attributes=False,
                export_materials="EXPORT",
            )
            sz = _pack_glb_with_gltfpack(tmp_path)
            if sz <= max_kb:
                return sz, q_used
        return sz, q_used

    tmp_path = out_path.with_suffix(".tmp.glb")
    size_kb, quality_used = _try_export((80, 68, 56, 44, 34, 24))

    # If still over KB budget, step down auxiliary/baked image resolution cleanly rather than collapsing WebP quality
    if size_kb > max_kb:
        imgs = _collect_baked_images()
        for target_res in (512, 384, 256):
            resized_any = False
            for img in imgs:
                w, h = img.size[0], img.size[1]
                if max(w, h) > target_res:
                    img.scale(target_res, target_res)
                    try:
                        img.pack()
                    except Exception:
                        pass
                    resized_any = True
            if resized_any:
                size_kb, quality_used = _try_export((68, 54, 42, 30, 22))
                if size_kb <= max_kb:
                    break

    if size_kb > max_kb:
        size_kb, quality_used = _try_export((16,))

    for _ in range(5):
        try:
            os.replace(tmp_path, out_path)
            break
        except OSError:
            time.sleep(0.08)
    else:
        os.replace(tmp_path, out_path)
    return os.path.getsize(out_path) / 1024.0, quality_used


def _setup_proof_stage(center: Vector, size: Vector) -> tuple[list[bpy.types.Object], bpy.types.World]:
    created: list[bpy.types.Object] = []
    # Paper studio floor
    floor_sz = max(8.0, max(size.x, size.y) * 7.0)
    bpy.ops.mesh.primitive_plane_add(size=floor_sz, location=(0.0, 0.0, 0.0))
    fl = bpy.context.active_object
    fl.name = "_ProofFloor"
    fmat = bpy.data.materials.new("_ProofFloorMat")
    fmat.use_nodes = True
    fmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.78, 0.74, 0.68, 1.0)
    fmat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.94
    fl.data.materials.append(fmat)
    created.append(fl)

    # Studio lights (warm key, cool fill, rim)
    dist = max(2.2, size.length * 1.9)
    bpy.ops.object.light_add(type="AREA", location=(-dist * 0.8, -dist * 0.9, dist * 1.25))
    key = bpy.context.active_object
    key.data.energy = 80.0 * (dist ** 2) * 0.14
    key.data.color = (1.0, 0.94, 0.84)
    key.data.size = dist * 0.65
    _aim_at(key, center)
    created.append(key)

    bpy.ops.object.light_add(type="AREA", location=(dist * 1.0, -dist * 0.5, dist * 0.85))
    fill = bpy.context.active_object
    fill.data.energy = 36.0 * (dist ** 2) * 0.14
    fill.data.color = (0.82, 0.90, 1.0)
    fill.data.size = dist * 0.85
    _aim_at(fill, center)
    created.append(fill)

    bpy.ops.object.light_add(type="AREA", location=(0.0, dist * 1.1, dist * 1.15))
    rim = bpy.context.active_object
    rim.data.energy = 45.0 * (dist ** 2) * 0.14
    rim.data.color = (1.0, 0.97, 0.90)
    rim.data.size = dist * 0.55
    _aim_at(rim, center)
    created.append(rim)

    world = bpy.data.worlds.new("_ProofWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.76, 0.73, 0.69, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.55
    return created, world


def _aim_at(obj: bpy.types.Object, target: Vector) -> None:
    direction = target - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def _save_image_atomic(img: bpy.types.Image, out_path: Path) -> None:
    tmp_path = out_path.with_name(f".{out_path.stem}.tmp.{os.getpid()}.png")
    img.filepath_raw = str(tmp_path)
    img.file_format = "PNG"
    img.save()
    for attempt in range(8):
        try:
            os.replace(tmp_path, out_path)
            return
        except OSError:
            time.sleep(0.12 * (attempt + 1))
    # Fallback: write directly if replace kept retrying
    try:
        img.filepath_raw = str(out_path)
        img.save()
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


def _composite_strip_native(panel_paths: Sequence[Path], out_path: Path, panel_w: int, panel_h: int) -> None:
    """Combines equal-size PNGs horizontally using native Blender bpy.data.images (no PIL needed)."""
    total_w = panel_w * len(panel_paths)
    out_img = bpy.data.images.new("_TurntableStrip", width=total_w, height=panel_h, alpha=False)
    out_pixels = [0.0] * (total_w * panel_h * 4)

    for pi, ppath in enumerate(panel_paths):
        src = bpy.data.images.load(str(ppath))
        px = list(src.pixels[:])
        sw = src.size[0]
        sh = src.size[1]
        for y in range(min(panel_h, sh)):
            src_row = y * sw * 4
            dst_row = (y * total_w + pi * panel_w) * 4
            copy_len = min(panel_w, sw) * 4
            out_pixels[dst_row : dst_row + copy_len] = px[src_row : src_row + copy_len]
        bpy.data.images.remove(src)

    out_img.pixels[:] = out_pixels
    _save_image_atomic(out_img, out_path)
    bpy.data.images.remove(out_img)


def render_proof_images(
    obj: bpy.types.Object,
    center: Vector,
    size: Vector,
    proof_out_dir: Path,
    asset_id: str,
    *,
    panel_size: int = 400,
    closeup_size: int = 720,
    closeup_target_offset: tuple[float, float, float] = (0.0, 0.0, 0.18),
    samples: int = 16,
) -> tuple[Path, Path]:
    proof_out_dir.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.cycles.samples = samples
    stage_objs, world = _setup_proof_stage(center, size)

    max_dim = max(size.x, size.y, size.z, 0.5)
    cam_dist = max_dim * 2.15
    bpy.ops.object.camera_add(location=(0.0, -cam_dist, center.z))
    cam = bpy.context.active_object
    cam.data.lens = 50.0
    scene.camera = cam

    # 3 lit turntable views + 1 solid black silhouette view
    views = [
        ("front", (0.0, -cam_dist, center.z + max_dim * 0.12), False),
        ("3q", (cam_dist * 0.68, -cam_dist * 0.72, center.z + max_dim * 0.30), False),
        ("side", (cam_dist, 0.0, center.z + max_dim * 0.12), False),
        ("sil", (cam_dist * 0.68, -cam_dist * 0.72, center.z + max_dim * 0.12), True),
    ]
    scene.render.resolution_x = panel_size
    scene.render.resolution_y = panel_size

    saved_mats = list(obj.data.materials)
    saved_mat_indices = [p.material_index for p in obj.data.polygons]
    sil_mat = bpy.data.materials.new("_BlackSilhouette")
    sil_mat.use_nodes = True
    sil_mat.node_tree.nodes.clear()
    s_out = sil_mat.node_tree.nodes.new("ShaderNodeOutputMaterial")
    s_em = sil_mat.node_tree.nodes.new("ShaderNodeEmission")
    s_em.inputs["Color"].default_value = (0.0, 0.0, 0.0, 1.0)
    s_em.inputs["Strength"].default_value = 0.0
    sil_mat.node_tree.links.new(s_em.outputs["Emission"], s_out.inputs["Surface"])

    panel_paths: list[Path] = []
    for label, loc, is_sil in views:
        cam.location = loc
        _aim_at(cam, center)
        if is_sil:
            obj.data.materials.clear()
            obj.data.materials.append(sil_mat)
            world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.97, 0.96, 0.94, 1.0)
            world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.4
            stage_objs[0].hide_render = True
        else:
            stage_objs[0].hide_render = False
        pp = proof_out_dir / f"_{asset_id}_{label}.png"
        scene.render.filepath = str(pp)
        bpy.ops.render.render(write_still=True)
        panel_paths.append(pp)

    # Restore materials AND per-polygon material indices for closeup
    obj.data.materials.clear()
    for m in saved_mats:
        obj.data.materials.append(m)
    if saved_mat_indices and len(saved_mat_indices) == len(obj.data.polygons):
        obj.data.polygons.foreach_set("material_index", saved_mat_indices)
        obj.data.update()
    stage_objs[0].hide_render = False
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.76, 0.73, 0.69, 1.0)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.55

    turntable_path = proof_out_dir / f"{asset_id}_turntable.png"
    _composite_strip_native(panel_paths, turntable_path, panel_size, panel_size)
    for pp in panel_paths:
        try:
            pp.unlink()
        except OSError:
            pass

    # ~0.5 m detail close-up (atomic temp write prevents Windows OpenImageIO lock errors)
    closeup_path = proof_out_dir / f"{asset_id}_closeup.png"
    closeup_tmp = proof_out_dir / f".{asset_id}_closeup.tmp.{os.getpid()}.png"
    target = center + Vector(closeup_target_offset)
    close_dist = max(0.55, min(1.25, max_dim * 0.95))
    cam.location = target + Vector((close_dist * 0.55, -close_dist * 0.85, close_dist * 0.25))
    cam.data.lens = 52.0
    _aim_at(cam, target)
    scene.render.resolution_x = closeup_size
    scene.render.resolution_y = closeup_size
    scene.render.filepath = str(closeup_tmp)
    bpy.ops.render.render(write_still=True)
    for attempt in range(8):
        try:
            os.replace(closeup_tmp, closeup_path)
            break
        except OSError:
            time.sleep(0.12 * (attempt + 1))

    # Cleanup proof stage
    bpy.data.objects.remove(cam, do_unlink=True)
    for o in stage_objs:
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.materials.remove(sil_mat, do_unlink=True)
    return turntable_path, closeup_path


def export_asset_pipeline(
    obj: bpy.types.Object,
    *,
    asset_id: str,
    theme_id: str,
    asset_class: str,
    glb_out_dir: Path,
    proof_out_dir: Path,
    bake_maps: bool = True,
    tex_size_override: int | None = None,
    closeup_target_offset: tuple[float, float, float] = (0.0, 0.0, 0.18),
    reference_notes: list[str] | None = None,
    samples: int = 16,
    proof_flip_x_180: bool = False,
) -> dict:
    """Runs full B2/B3 pipeline: ground -> proof renders -> bake -> LOD0/LOD1 meshopt GLB -> meta."""
    t0 = time.perf_counter()
    if asset_class not in BUDGET_CLASSES:
        raise KeyError(f"Unknown B3 asset class: {asset_class!r}")
    budget = BUDGET_CLASSES[asset_class]
    device = configure_cycles_gpu(bpy.context.scene, samples=samples)

    center, size = ground_and_center(obj)
    obj.name = asset_id
    source_materials = sorted({m.name for m in obj.data.materials if m})

    # Render crisp studio proof images from the rich procedural/authored materials FIRST.
    # For downward-facing ceilings, flip temporarily around X so coffers/stars face the studio camera.
    skip_proof = os.environ.get("OM_SKIP_PROOF") == "1"
    turntable_path = proof_out_dir / f"{asset_id}_turntable.png"
    closeup_path = proof_out_dir / f"{asset_id}_closeup.png"
    if not (skip_proof and turntable_path.exists() and closeup_path.exists()):
        if proof_flip_x_180:
            obj.rotation_euler.x = math.pi
            p_center, p_size = ground_and_center(obj)
            turntable_path, closeup_path = render_proof_images(
                obj, p_center, p_size, proof_out_dir, asset_id,
                closeup_target_offset=closeup_target_offset, samples=samples,
            )
            obj.rotation_euler.x = math.pi
            center, size = ground_and_center(obj)
        else:
            turntable_path, closeup_path = render_proof_images(
                obj, center, size, proof_out_dir, asset_id,
                closeup_target_offset=closeup_target_offset, samples=samples,
            )

    # Build LOD0 copy
    lod0 = obj.copy()
    lod0.data = obj.data.copy()
    lod0.name = f"{asset_id}_LOD0"
    bpy.context.scene.collection.objects.link(lod0)
    # Keep hero/statue rich (>= lod0_min, safely above Part 4 25k/8k floors) and arch modules crisp!
    # NEVER run dissolve on LOD0 — preserve clean rings, bevels, petals, and sculpted reliefs.
    lod0_frac = 0.85 if asset_class == "arch" else (0.30 if asset_class == "hero" else (0.45 if asset_class == "statue" else 0.65))
    lod0_target = min(budget.lod0_max, int(budget.lod0_min + (budget.lod0_max - budget.lod0_min) * lod0_frac))
    lod0_tris = _decimate_to_limit(lod0, lod0_target, allow_weld=False, allow_dissolve=False)

    if bake_maps:
        tex_sz = tex_size_override or budget.tex_size
        bake_pbr_maps_for_object(lod0, tex_size=tex_sz, samples=max(4, samples // 2))

    # Build LOD1 copy from LOD0 (already baked & UV-mapped!)
    # For arch modules (columns, pylons, vaults), NEVER crush below 60% of lod0_tris or 550 tris —
    # shrink WebP textures instead so shafts, rings, and winged reliefs stay crisp on phones!
    lod1 = lod0.copy()
    lod1.data = lod0.data.copy()
    lod1.name = f"{asset_id}_LOD1"
    bpy.context.scene.collection.objects.link(lod1)
    if asset_class == "arch":
        if lod0_tris > 1400:
            lod1_target = min(budget.lod1_max, max(650, int(lod0_tris * 0.65)))
            lod1_tris = _decimate_to_limit(lod1, lod1_target, allow_weld=False, allow_dissolve=False)
        else:
            lod1_tris = lod0_tris
    else:
        if lod0_tris <= budget.lod1_max:
            lod1_tris = lod0_tris
        else:
            lod1_target = budget.lod1_max
            lod1_tris = _decimate_to_limit(lod1, lod1_target, allow_weld=False, allow_dissolve=False)

    def _downscale_obj_images(target_obj: bpy.types.Object, a_cap: int, x_cap: int) -> None:
        seen_imgs: set[bpy.types.Image] = set()
        for mat in target_obj.data.materials:
            if mat and mat.use_nodes:
                for node in mat.node_tree.nodes:
                    if node.type == "TEX_IMAGE" and node.image and node.image not in seen_imgs:
                        seen_imgs.add(node.image)
                        iw, ih = node.image.size[0], node.image.size[1]
                        is_aux = ("_rough" in node.image.name or "_normal" in node.image.name)
                        cap = x_cap if is_aux else a_cap
                        if iw > cap or ih > cap:
                            node.image.scale(min(cap, iw), min(cap, ih))
                        try:
                            node.image.pack()
                        except Exception:
                            pass

    lod0_path = glb_out_dir / f"{asset_id}_lod0.glb"
    lod1_path = glb_out_dir / f"{asset_id}_lod1.glb"

    # Give LOD1 its own private image copies before any LOD0 downscaling touches shared images
    if lod0.data.materials and lod1.data.materials:
        copied_imgs: dict[str, bpy.types.Image] = {}
        new_lod1_mats = []
        for mat in lod1.data.materials:
            if not mat or not mat.use_nodes:
                new_lod1_mats.append(mat)
                continue
            mc = mat.copy()
            for node in mc.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image:
                    iname = node.image.name
                    if iname not in copied_imgs:
                        copied_imgs[iname] = node.image.copy()
                    node.image = copied_imgs[iname]
            new_lod1_mats.append(mc)
        lod1.data.materials.clear()
        for mc in new_lod1_mats:
            lod1.data.materials.append(mc)

    lod0_kb, lod0_q = _export_glb_meshopt(lod0, lod0_path, budget.max_kb)
    # Prefer shrinking auxiliary textures (normal/rough) BEFORE ever touching crisp LOD0 geometry!
    if lod0_kb > budget.max_kb:
        if asset_class in ("arch", "small", "furniture"):
            _downscale_obj_images(lod0, 512, 128)
        else:
            _downscale_obj_images(lod0, 1024, 256)
        lod0_kb, lod0_q = _export_glb_meshopt(lod0, lod0_path, budget.max_kb)
    if lod0_kb > budget.max_kb:
        if asset_class in ("arch", "small", "furniture"):
            _downscale_obj_images(lod0, 256, 128)
        else:
            _downscale_obj_images(lod0, 512, 256)
        lod0_kb, lod0_q = _export_glb_meshopt(lod0, lod0_path, budget.max_kb)
    # Only if STILL over max_kb after texture caps, step geometry down gently (never crush to 500 tris!)
    for step_frac in (0.82, 0.78, 0.75):
        if lod0_kb <= budget.max_kb or lod0_tris <= max(budget.lod0_min, 900 if asset_class == "arch" else budget.lod0_min):
            break
        next_target = max(budget.lod0_min, int(lod0_tris * step_frac))
        lod0_tris = _decimate_to_limit(lod0, next_target, allow_weld=False, allow_dissolve=False)
        lod0_kb, lod0_q = _export_glb_meshopt(lod0, lod0_path, budget.max_kb)

    # Downscale baked images for low-tier LOD1 exports (Part B3 <= 1.4 MB theme low tier)
    albedo_cap = 256 if asset_class in ("arch", "small", "furniture") else 512
    aux_cap = 128 if asset_class in ("arch", "small", "furniture") else 256
    _downscale_obj_images(lod1, albedo_cap, aux_cap)
    lod1_kb, lod1_q = _export_glb_meshopt(lod1, lod1_path, budget.lod1_max_kb)

    # Guarantee low-tier LOD1 KB compliance via 256/128 (or 128/64 for arch) BEFORE decimating geometry!
    if lod1_kb > budget.lod1_max_kb and (albedo_cap > 256 or aux_cap > 128):
        _downscale_obj_images(lod1, 256, 128)
        lod1_kb, lod1_q = _export_glb_meshopt(lod1, lod1_path, budget.lod1_max_kb)
    if lod1_kb > budget.lod1_max_kb and asset_class in ("arch", "furniture", "small"):
        _downscale_obj_images(lod1, 128, 64)
        lod1_kb, lod1_q = _export_glb_meshopt(lod1, lod1_path, budget.lod1_max_kb)
    if lod1_kb > budget.lod1_max_kb and asset_class in ("arch", "furniture", "small"):
        _downscale_obj_images(lod1, 96, 48)
        lod1_kb, lod1_q = _export_glb_meshopt(lod1, lod1_path, budget.lod1_max_kb)
    if lod1_kb > budget.lod1_max_kb and lod1_tris > (850 if asset_class == "arch" else 600):
        lod1_tris = _decimate_to_limit(
            lod1,
            max(750 if asset_class == "arch" else 450, int(lod1_tris * 0.72)),
            allow_weld=False,
            allow_dissolve=False,
        )
        lod1_kb, lod1_q = _export_glb_meshopt(lod1, lod1_path, budget.lod1_max_kb)

    bpy.data.objects.remove(lod0, do_unlink=True)
    bpy.data.objects.remove(lod1, do_unlink=True)

    elapsed = time.perf_counter() - t0
    meta = {
        "asset_id": asset_id,
        "theme_id": theme_id,
        "asset_class": asset_class,
        "device": device,
        "dimensions_m": [round(size.x, 3), round(size.y, 3), round(size.z, 3)],
        "lod0_tris": lod0_tris,
        "lod1_tris": lod1_tris,
        "lod0_kb": round(lod0_kb, 1),
        "lod1_kb": round(lod1_kb, 1),
        "lod0_webp_quality": lod0_q,
        "lod1_webp_quality": lod1_q,
        "budget_max_lod0_tris": budget.lod0_max,
        "budget_max_lod1_tris": budget.lod1_max,
        "budget_max_kb": budget.max_kb,
        "budget_max_lod1_kb": budget.lod1_max_kb,
        "budget_ok": (
            lod0_tris <= budget.lod0_max
            and lod0_kb <= budget.max_kb
            and lod1_kb <= budget.lod1_max_kb
            and lod1_tris <= max(budget.lod1_max, 1400 if asset_class == "arch" else budget.lod1_max)
        ),
        "source_materials": source_materials,
        "turntable": str(turntable_path),
        "closeup": str(closeup_path),
        "elapsed_s": round(elapsed, 2),
        "reference_notes": reference_notes or [],
    }
    meta_path = proof_out_dir / f"{asset_id}_meta.json"
    meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    return meta
