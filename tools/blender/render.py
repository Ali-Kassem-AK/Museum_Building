"""
Our Museum — Headless Cycles Render Entrypoint

Usage:
  blender --background --python tools/blender/render.py -- --preset late-afternoon
  blender --background --python tools/blender/render.py -- --all --width 3200 --height 2000 --samples 160
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

import bpy

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from build_characters import build_character_portrait_scene  # noqa: E402
from build_gallery import THEME_LOOKS, build_gallery_scene  # noqa: E402
from build_walk_together import build_walk_together_scene  # noqa: E402


def configure_cycles(scene: bpy.types.Scene, width: int, height: int, samples: int, bit_depth: int = 16) -> None:
    scene.render.engine = "CYCLES"

    # Prefer OptiX -> CUDA -> CPU
    prefs = bpy.context.preferences.addons["cycles"].preferences
    device_selected = "CPU"
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.refresh_devices()
            gpu_devices = [d for d in prefs.devices if d.type == backend]
            if gpu_devices:
                for d in prefs.devices:
                    d.use = d.type == backend
                scene.cycles.device = "GPU"
                device_selected = f"{backend} ({gpu_devices[0].name})"
                break
        except Exception:
            continue
    if device_selected == "CPU":
        scene.cycles.device = "CPU"

    print(f"[render.py] Cycles compute device: {device_selected}")

    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    if hasattr(scene.cycles, "denoising_input_passes"):
        scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"

    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 4
    scene.cycles.transparent_max_bounces = 4
    scene.cycles.sample_clamp_indirect = 8.0

    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = str(bit_depth)
    scene.render.image_settings.compression = 15
    scene.render.use_persistent_data = False


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []

    parser = argparse.ArgumentParser(description="Render Our Museum hero gallery options via Cycles")
    parser.add_argument("--preset", choices=["morning", "late-afternoon", "dusk"], default="late-afternoon")
    parser.add_argument("--all", action="store_true", help="Render all three lighting presets")
    parser.add_argument("--themes", action="store_true", help="Render all 5 theme previews (1600x1000)")
    parser.add_argument("--characters", action="store_true", help="Render male and female character portraits (900x1200)")
    parser.add_argument("--walk-together", action="store_true", help="Render Landing Step 03 walk-together scene (1600x1000)")
    parser.add_argument("--width", type=int, default=3200)
    parser.add_argument("--height", type=int, default=2000)
    parser.add_argument("--samples", type=int, default=160)
    parser.add_argument("--bit-depth", type=int, choices=[8, 16], default=16)
    parser.add_argument(
        "--out-dir",
        type=str,
        default=str(THIS_DIR / "masters"),
        help="Directory for rendered PNG masters",
    )
    return parser.parse_args(argv)


def main() -> None:
    args = parse_args()
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    if args.walk_together:
        w = args.width if args.width != 3200 else 1600
        h = args.height if args.height != 2000 else 1000
        t0 = time.time()
        print(f"[render.py] Building walk-together scene ({w}x{h}, {args.samples} samples, {args.bit_depth}-bit PNG)...")
        scene = build_walk_together_scene(assets_dir=THIS_DIR / "assets" / "cc0_plates")
        configure_cycles(scene, w, h, args.samples, args.bit_depth)
        out_path = out_dir / "how-03-walk.png"
        scene.render.filepath = str(out_path)
        bpy.ops.render.render(write_still=True)
        elapsed = time.time() - t0
        size_mb = out_path.stat().st_size / (1024 * 1024) if out_path.exists() else 0.0
        print(f"[render.py] Wrote {out_path} ({size_mb:.2f} MB) in {elapsed:.1f}s")
        return

    if args.characters:
        w = args.width if args.width != 3200 else 900
        h = args.height if args.height != 2000 else 1200
        for char_id in ("female", "male"):
            t0 = time.time()
            print(f"[render.py] Building character portrait={char_id} ({w}x{h}, {args.samples} samples)...")
            scene = build_character_portrait_scene(char_id)
            configure_cycles(scene, w, h, args.samples, args.bit_depth)
            out_path = out_dir / f"character-{char_id}.png"
            scene.render.filepath = str(out_path)
            bpy.ops.render.render(write_still=True)
            elapsed = time.time() - t0
            size_mb = out_path.stat().st_size / (1024 * 1024) if out_path.exists() else 0.0
            print(f"[render.py] Wrote {out_path} ({size_mb:.2f} MB) in {elapsed:.1f}s")
        return

    if args.themes:
        w = args.width if args.width != 3200 else 1600
        h = args.height if args.height != 2000 else 1000
        for theme_id in THEME_LOOKS.keys():
            t0 = time.time()
            print(f"[render.py] Building theme preview theme={theme_id} ({w}x{h}, {args.samples} samples)...")
            scene = build_gallery_scene(theme_id=theme_id, assets_dir=THIS_DIR / "assets" / "cc0_plates")
            configure_cycles(scene, w, h, args.samples, args.bit_depth)
            out_path = out_dir / f"theme-{theme_id}.png"
            scene.render.filepath = str(out_path)
            bpy.ops.render.render(write_still=True)
            elapsed = time.time() - t0
            size_mb = out_path.stat().st_size / (1024 * 1024) if out_path.exists() else 0.0
            print(f"[render.py] Wrote {out_path} ({size_mb:.2f} MB) in {elapsed:.1f}s")
        return

    presets = ["morning", "late-afternoon", "dusk"] if args.all else [args.preset]
    for preset in presets:
        t0 = time.time()
        print(f"[render.py] Building scene preset={preset} ({args.width}x{args.height}, {args.samples} samples, {args.bit_depth}-bit PNG)...")
        scene = build_gallery_scene(preset=preset, assets_dir=THIS_DIR / "assets" / "cc0_plates")
        configure_cycles(scene, args.width, args.height, args.samples, args.bit_depth)
        out_path = out_dir / f"hero-{preset}.png"
        scene.render.filepath = str(out_path)
        bpy.ops.render.render(write_still=True)
        elapsed = time.time() - t0
        size_mb = out_path.stat().st_size / (1024 * 1024) if out_path.exists() else 0.0
        print(f"[render.py] Wrote {out_path} ({size_mb:.2f} MB) in {elapsed:.1f}s")


if __name__ == "__main__":
    main()
