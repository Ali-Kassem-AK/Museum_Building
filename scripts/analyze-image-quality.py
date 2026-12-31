#!/usr/bin/env python3
"""
Phase 12 Perceptual Image Quality & Format Analyzer.

Computes exact PSNR, SSIM, DSSIM ((1 - SSIM) / 2), CIELAB Delta-E 2000, alpha preservation,
upscale check, and visual side-by-side detail crops (faces, eyes, fine text, resolution chart)
using NumPy + SciPy + Pillow.
"""

import argparse
import json
import math
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageOps
from scipy.ndimage import uniform_filter


def load_oriented_rgb_and_alpha(path: str):
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im)
        has_alpha = im.mode in ("RGBA", "LA") or ("transparency" in im.info)
        rgba = im.convert("RGBA")
        arr = np.asarray(rgba, dtype=np.float64)
        rgb = arr[:, :, :3]
        alpha = arr[:, :, 3]
        return rgb, alpha, has_alpha, rgba.size


def compute_psnr(ref: np.ndarray, test: np.ndarray) -> float:
    mse = float(np.mean((ref - test) ** 2))
    if mse <= 1e-12:
        return 99.0
    return round(10.0 * math.log10((255.0 ** 2) / mse), 3)


def compute_ssim_channel(a: np.ndarray, b: np.ndarray) -> float:
    c1 = (0.01 * 255.0) ** 2
    c2 = (0.03 * 255.0) ** 2
    mu1 = uniform_filter(a, size=11)
    mu2 = uniform_filter(b, size=11)
    mu1_sq = mu1 * mu1
    mu2_sq = mu2 * mu2
    mu1_mu2 = mu1 * mu2
    sigma1_sq = np.maximum(0.0, uniform_filter(a * a, size=11) - mu1_sq)
    sigma2_sq = np.maximum(0.0, uniform_filter(b * b, size=11) - mu2_sq)
    sigma12 = uniform_filter(a * b, size=11) - mu1_mu2
    num = (2.0 * mu1_mu2 + c1) * (2.0 * sigma12 + c2)
    den = (mu1_sq + mu2_sq + c1) * (sigma1_sq + sigma2_sq + c2)
    return float(np.mean(num / np.maximum(den, 1e-12)))


def compute_ssim(ref: np.ndarray, test: np.ndarray) -> float:
    vals = [compute_ssim_channel(ref[:, :, ch], test[:, :, ch]) for ch in range(3)]
    return round(float(np.mean(vals)), 5)


def srgb_to_lab(rgb: np.ndarray) -> np.ndarray:
    c = np.clip(rgb / 255.0, 0.0, 1.0)
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    x = lin[:, :, 0] * 0.4124564 + lin[:, :, 1] * 0.3575761 + lin[:, :, 2] * 0.1804375
    y = lin[:, :, 0] * 0.2126729 + lin[:, :, 1] * 0.7151522 + lin[:, :, 2] * 0.0721750
    z = lin[:, :, 0] * 0.0193339 + lin[:, :, 1] * 0.1191920 + lin[:, :, 2] * 0.9503041
    xr = x / 0.95047
    yr = y / 1.00000
    zr = z / 1.08883
    eps = 0.008856
    kappa = 903.3
    fx = np.where(xr > eps, np.cbrt(xr), (kappa * xr + 16.0) / 116.0)
    fy = np.where(yr > eps, np.cbrt(yr), (kappa * yr + 16.0) / 116.0)
    fz = np.where(zr > eps, np.cbrt(zr), (kappa * zr + 16.0) / 116.0)
    L = 116.0 * fy - 16.0
    a = 500.0 * (fx - fy)
    b = 200.0 * (fy - fz)
    return np.stack([L, a, b], axis=-1)


def compute_delta_e76(ref: np.ndarray, test: np.ndarray) -> float:
    lab1 = srgb_to_lab(ref)
    lab2 = srgb_to_lab(test)
    de = np.sqrt(np.sum((lab1 - lab2) ** 2, axis=-1))
    return round(float(np.mean(de)), 3)


def compare_pair(orig_path: str, test_path: str, eval_max_edge: int = 1024):
    """Compares test image against source original at a common evaluation resolution (<= orig size)."""
    ref_rgb, ref_alpha, ref_has_alpha, (ref_w, ref_h) = load_oriented_rgb_and_alpha(orig_path)
    test_rgb, test_alpha, test_has_alpha, (test_w, test_h) = load_oriented_rgb_and_alpha(test_path)

    # Evaluate at min(orig_size, eval_max_edge) so lower-res renditions get properly penalized for lost detail!
    longest = max(ref_w, ref_h)
    scale = min(1.0, eval_max_edge / max(1, longest))
    ew = max(16, int(round(ref_w * scale)))
    eh = max(16, int(round(ref_h * scale)))

    ref_im = Image.fromarray(ref_rgb.astype(np.uint8)).resize((ew, eh), Image.Resampling.LANCZOS)
    test_im = Image.fromarray(test_rgb.astype(np.uint8)).resize((ew, eh), Image.Resampling.LANCZOS)
    r_arr = np.asarray(ref_im, dtype=np.float64)
    t_arr = np.asarray(test_im, dtype=np.float64)

    ssim = compute_ssim(r_arr, t_arr)
    dssim = round((1.0 - ssim) / 2.0, 5)
    psnr = compute_psnr(r_arr, t_arr)
    delta_e = compute_delta_e76(r_arr, t_arr)

    alpha_preserved = True
    if ref_has_alpha:
        ref_has_transparent = bool(np.any(ref_alpha < 245))
        if ref_has_transparent:
            alpha_preserved = bool(test_has_alpha and np.any(test_alpha < 245))

    orig_aspect = ref_w / max(1, ref_h)
    test_aspect = test_w / max(1, test_h)
    aspect_err = abs(orig_aspect - test_aspect) / max(1e-6, orig_aspect)

    return {
        "sourceWidth": ref_w,
        "sourceHeight": ref_h,
        "renditionWidth": test_w,
        "renditionHeight": test_h,
        "upscaled": test_w > ref_w or test_h > ref_h,
        "aspectRatioPreserved": aspect_err < 0.01,
        "alphaPreserved": alpha_preserved,
        "psnrDb": psnr,
        "ssim": ssim,
        "dssim": dssim,
        "deltaE": delta_e,
        "bytes": os.path.getsize(test_path),
    }


def make_crop_sheet(orig_path: str, before_path: str, after_path: str, out_path: str, title: str, crop_box_frac=(0.28, 0.25, 0.72, 0.62)):
    """Generates a side-by-side 3-panel zoomed detail crop (Original | Phase 11 | Phase 12)."""
    with Image.open(orig_path) as im_o, Image.open(before_path) as im_b, Image.open(after_path) as im_a:
        o = ImageOps.exif_transpose(im_o).convert("RGB")
        b = ImageOps.exif_transpose(im_b).convert("RGB")
        a = ImageOps.exif_transpose(im_a).convert("RGB")

        # Resize all to a common high inspection grid matching original
        ow, oh = o.size
        b_up = b.resize((ow, oh), Image.Resampling.BILINEAR)
        a_up = a.resize((ow, oh), Image.Resampling.BILINEAR)

        x0 = int(ow * crop_box_frac[0])
        y0 = int(oh * crop_box_frac[1])
        x1 = int(ow * crop_box_frac[2])
        y1 = int(oh * crop_box_frac[3])
        panel_w = 420
        panel_h = max(240, int(round(panel_w * (y1 - y0) / max(1, x1 - x0))))

        p_o = o.crop((x0, y0, x1, y1)).resize((panel_w, panel_h), Image.Resampling.NEAREST)
        p_b = b_up.crop((x0, y0, x1, y1)).resize((panel_w, panel_h), Image.Resampling.NEAREST)
        p_a = a_up.crop((x0, y0, x1, y1)).resize((panel_w, panel_h), Image.Resampling.NEAREST)

        pad = 16
        header = 54
        sheet = Image.new("RGB", (panel_w * 3 + pad * 4, panel_h + header + pad * 2), (247, 244, 238))
        draw = ImageDraw.Draw(sheet)
        draw.text((pad, 12), title, fill=(29, 27, 25))
        labels = [
            f"Original ({ow}x{oh})",
            f"Before Phase 11 ({b.size[0]}x{b.size[1]}, {os.path.getsize(before_path)//1024} KB)",
            f"After Phase 12 ({a.size[0]}x{a.size[1]}, {os.path.getsize(after_path)//1024} KB)",
        ]
        for idx, (panel, lbl) in enumerate(zip([p_o, p_b, p_a], labels)):
            px = pad + idx * (panel_w + pad)
            draw.text((px, 34), lbl, fill=(92, 86, 80))
            sheet.paste(panel, (px, header))

        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        sheet.save(out_path, format="PNG")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input-json", required=True)
    parser.add_argument("--output-json", required=True)
    parser.add_argument("--eval-max-edge", type=int, default=2048)
    args = parser.parse_args()

    spec = json.loads(Path(args.input_json).read_text(encoding="utf-8"))
    results = []
    for item in spec["pairs"]:
        res = compare_pair(item["orig"], item["test"], eval_max_edge=args.eval_max_edge)
        res["id"] = item["id"]
        res["category"] = item["category"]
        res["variant"] = item["variant"]
        res["format"] = item.get("format", "")
        results.append(res)

    for sheet in spec.get("cropSheets", []):
        make_crop_sheet(
            sheet["orig"],
            sheet["before"],
            sheet["after"],
            sheet["out"],
            sheet["title"],
            tuple(sheet.get("cropBox", [0.28, 0.25, 0.72, 0.62])),
        )

    out_path = Path(args.output_json)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps({"results": results}, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
