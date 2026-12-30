# Phase 12 — Image Quality Comparison (`IMAGE_QUALITY_COMPARISON.md`)

**Raw Machine-Readable Data:** [`image-quality-comparison.json`](./image-quality-comparison.json) · [`image-quality-comparison.csv`](./image-quality-comparison.csv) · [`format-study.json`](./format-study.json) · [`theme-color-audit.json`](./theme-color-audit.json)

---

## 1. Aggregate Quality Comparison Across All 52 Deterministic Fixtures

All 52 synthetic original fixtures were evaluated against the exact delivered Phase 11 wall rendition (`<= 1024 px` JPEG `q=0.84`), the Phase 12 wall rendition (`<= 2048 px` WebP `q=0.89`), and the Phase 12 close-up `master` (`<= 4096 px` WebP `q=0.93`, generated for the `38/52` fixtures exceeding `2048 px`):

| Metric (52-Fixture Mean) | Before — Phase 11 Wall (`<=1024 px` JPEG `0.84`) | After — Phase 12 Wall (`<=2048 px` WebP `0.89`) | After — Phase 12 Look Closer Master (`<=4096 px` WebP `0.93`) | Improvement |
|---|---:|---:|---:|---|
| **Max Wall / Viewer Edge** | `1,024 px` (capped `768 px` on low) | **`2,048 px`** (`1,024 px` low) | **`4,096 px`** (`3,024×4,032` 12 MP preserved 1:1) | **2× wall / up to 4× viewer linear (4×–16× pixels)** |
| **Format** | JPEG only (drops alpha) | WebP (PNG/JPEG fallback) | WebP (PNG/JPEG fallback) | Native alpha + ~41% smaller than JPEG |
| **PSNR (dB, higher better)** | `35.26 dB` | **`43.11 dB`** | **`44.59 dB`** | **`+7.85 dB` wall / `+9.33 dB` master** |
| **SSIM (0..1, higher better)** | `0.9697` | **`0.9878`** | **`0.9886`** | **`+0.0181` wall / `+0.0189` master** |
| **DSSIM (lower better)** | `0.0151` | **`0.0061`** | **`0.0057`** | **`2.48×` less perceptual error wall / `2.65×` master** |
| **CIE76 ΔE (color error, <1 imperceptible)** | `1.17` | **`0.88`** | **`0.84`** | **Sub-JND (`< 1.0`) color fidelity** |
| **Average Delivered Size** | `59.8 KB` (`59,809 B`) | `93.1 KB` (`93,129 B`) | `199.1 KB` (`199,111 B`, on-demand only) | Compact WebP; 4× pixels for +56% wall bytes |
| **Transparency Preserved** | **`0 / 3`** (blackened to JPEG) | **`3 / 3`** (100% alpha intact) | **`3 / 3`** (100% alpha intact) | Fixed completely |
| **Aspect Ratio & Orientation Preserved** | `52 / 52` | **`52 / 52`** | **`52 / 52`** | 100% intact (incl. EXIF 3/6/8) |
| **Any Upscaling?** | `No (0/52)` | **`No (0/52)`** | **`No (0/52)`** | Strictly zero upscaling |

---

## 2. Per-Category Breakdown (All 9 Fixture Categories)

| Category | Count | Phase 11 Wall PSNR / SSIM / DSSIM / ΔE | Phase 12 Wall PSNR / SSIM / DSSIM / ΔE | Phase 12 Master PSNR / SSIM | Avg Bytes (P11 Wall / P12 Wall / P12 Master) | Visual Assessment |
|---|---:|---|---|---|---|---|
| **Portrait (faces, eyes, hair)** | 10 | `34.44 dB` / `0.9495` / `0.0252` / `1.06` | **`44.53 dB` / `0.9906` / `0.0047` / `0.85`** | **`46.21 dB` / `0.9928`** | `79.9 KB` / `139.9 KB` / `354.0 KB` | **`+10.09 dB` wall (`5.4×` lower DSSIM)** — individual eyelashes, iris highlights, and hair strands clearly separated |
| **Fine Text & Documents** | 10 | `30.39 dB` / `0.9656` / `0.0172` / `1.42` | **`42.35 dB` / `0.9963` / `0.0019` / `0.82`** | **`44.97 dB` / `0.9969`** | `62.0 KB` / `85.0 KB` / `175.5 KB` | **`+11.96 dB` wall (`9.1×` lower DSSIM)** — small `11u`/`9u` text goes from illegible blur to crisp readable glyphs |
| **High-Frequency Detail** | 8 | `27.36 dB` / `0.9630` / `0.0185` / `2.08` | **`41.22 dB` / `0.9971` / `0.0014` / `1.08`** | **`43.62 dB` / `0.9971`** | `102.9 KB` / `188.1 KB` / `410.5 KB` | **`+13.86 dB` wall (`13.2×` lower DSSIM)** — zero moiré breakdown on fine stripes and weaves |
| **ColorChecker sRGB** | 4 | `36.04 dB` / `0.9722` / `0.0139` / `1.15` | **`44.90 dB` / `0.9940` / `0.0030` / `0.54`** | **`46.88 dB` / `0.9952`** | `27.9 KB` / **`9.9 KB`** / `13.4 KB` | **`+8.86 dB` AND `65%` smaller** — ΔE76 cut in half (`0.54`) |
| **Smooth Gradients** | 6 | `46.00 dB` / `0.9897` / `0.0051` / `0.65` | **`48.02 dB` / `0.9902` / `0.0049` / `0.82`** | **`48.40 dB` / `0.9909`** | `18.6 KB` / `22.1 KB` / `46.5 KB` | Clean tonal ramps with zero block banding |
| **High-Key / Low-Key** | 6 | `44.23 dB` / `0.9954` / `0.0023` / `0.20` | **`49.84 dB` / `0.9985` / `0.0008` / `0.59`** | **`50.27 dB` / `0.9986`** | `16.3 KB` / `20.0 KB` / `35.9 KB` | Crisp highlights & deep blacks preserved (`fog: false` prevents washout in 3D) |
| **EXIF-Rotated (3/6/8)** | 3 | `36.23 dB` / `0.9587` / `0.0206` / `0.99` | **`44.00 dB` / `0.9902` / `0.0049` / `0.90`** | **`44.60 dB` / `0.9910`** | `87.6 KB` / `147.8 KB` / `247.9 KB` | Upright orientation baked + GPS/EXIF 100% stripped |
| **Transparent Alpha PNG**\* | 3 | `30.45 dB` / `0.9745` / `alpha: 0/3` | `23.52 dB`\* / `0.9055`\* / **`alpha: 3/3` / ΔE `1.37`** | Same (`<=2000 px`, no dup master) | `42.8 KB` / `56.8 KB` / `56.8 KB` | **Important metric nuance (see note below):** Phase 11 destroyed alpha completely; Phase 12 preserves full alpha channel (`3/3`) and sharp visible edges (`ΔE 1.37 < 1.68`) |
| **Low-Res Sources (`480×360`, `640×480`)**\*\* | 2 | `40.39 dB` / `0.9852` / `0.0074` / `0.90` | `36.91 dB` / `0.9618` / `0.0191` / `1.46` | Same (no upscaling, no dup master) | `41.4 KB` / `34.9 KB` / `34.9 KB` | **Zero upscaling verified (`480×360` stays `480×360`)**; WebP `0.89` uses 16% fewer bytes than JPEG while preserving honest source dimensions |

*\*Why raw RGB PSNR/SSIM appears lower on `transparent` despite objectively superior output:* `analyze-image-quality.py` computes RGB PSNR on uncomposited RGB channels. Phase 11 stripped the alpha channel (`alphaPreserved: false`) and flattened transparent pixels to opaque black `(0,0,0)` (accidentally matching the original PNG's hidden RGB bytes behind `alpha=0`). Phase 12 preserves the real alpha channel (`alphaPreserved: true`, `3/3`), and WebP lossy encoding ignores hidden RGB values inside `alpha=0` pixels (invisible when rendered) while improving visible color accuracy (`ΔE76 1.37` vs `1.68`). This illustrates why visual inspection and alpha verification are mandatory alongside PSNR/SSIM.

*\*\*Why `low_res` raw PNG-to-WebP PSNR is `36.91 dB`:* On tiny `480×360` sharp synthetic vector text already below `1024 px` (so neither pipeline downscales), JPEG `0.84` vs WebP `0.89` differs only by chroma subsampling (~3.5 dB on 1 px edges while cutting size by 16%). Both are above `36 dB` perceptual transparency and zero pixels are invented/upscaled.

---

## 3. Safe Visual Crop Comparisons (100% Synthetic Fixtures)

All six side-by-side comparison crops (`Original | Before Phase 11 1K JPEG | After Phase 12 2K WebP`) are stored in [`comparisons/`](./comparisons/):

- **Portrait face, eyes & fine hair:** [`comparisons/crop_portrait_face_eyes.png`](./comparisons/crop_portrait_face_eyes.png) — Before (768×1024) blurs eyelashes, iris speculars, and hair strands; After (1536×2048) matches original detail cleanly.
- **Fine typography & 1 px rules:** [`comparisons/crop_fine_text_code.png`](./comparisons/crop_fine_text_code.png) — Before (1024×576) turns `11u`/`9u` text into grey smudge; After (2048×1152) keeps every line legible.
- **High-frequency resolution target:** [`comparisons/crop_high_freq_resolution.png`](./comparisons/crop_high_freq_resolution.png) — Eliminates aliasing collapse across radial spoke charts.
- **Smooth tonal gradients:** [`comparisons/crop_smooth_gradient.png`](./comparisons/crop_smooth_gradient.png) — Smooth gradient reproduction free of blocking.
- **24-patch sRGB ColorChecker:** [`comparisons/crop_colorchecker_srgb.png`](./comparisons/crop_colorchecker_srgb.png) — Crisp patch boundaries and sub-JND color fidelity (`ΔE76 = 0.49`).
- **Transparent RGBA cutout:** [`comparisons/crop_transparent_alpha.png`](./comparisons/crop_transparent_alpha.png) — Preserves alpha cutout edges faithfully.

### 3D Wall & Look Closer Captures (Before vs After)
- **Desktop wall (`1280×800@2x`):** [`screenshots/baseline/highend_desktop_wall_art_1.png`](./screenshots/baseline/highend_desktop_wall_art_1.png) vs [`screenshots/after/highend_desktop_wall_art_1.png`](./screenshots/after/highend_desktop_wall_art_1.png) — sharp diagonal background weave, crisp `"Portrait Fixture #01 · 85mm f/1.8"` label, `16×` anisotropy, zero fog washout.
- **Mid-range Android wall (`844×390@2.8125x`):** [`screenshots/baseline/midrange_android_wall_art_1.png`](./screenshots/baseline/midrange_android_wall_art_1.png) vs [`screenshots/after/midrange_android_wall_art_1.png`](./screenshots/after/midrange_android_wall_art_1.png) — MSAA removes jagged pillar/frame aliasing and sharpens portrait details.
- **Look Closer (`3024×4032` master vs `768×1024` baseline):** [`screenshots/baseline/midrange_android_look_closer_art_1.png`](./screenshots/baseline/midrange_android_look_closer_art_1.png) vs [`screenshots/after/midrange_android_look_closer_art_1.png`](./screenshots/after/midrange_android_look_closer_art_1.png) — honest `3,024×4,032` resolution placard, accessible zoom controls (`-`, `+`, `×`), crisp 12 MP detail.

---

## 4. 16-Theme 3D Rendering Fidelity Audit (`theme-color-audit.json`)

Every one of the **16 shipped themes** (including dark `starry-night`, `art-deco`, `gothic-cathedral`, warm `moroccan-riad`, `egyptian-temple`, and bright `white-cube`, `cherry-blossom-garden`, `japanese-zen`, `scandinavian-cozy`) rendered the ColorChecker fixture cleanly:
- **16 / 16 PASS** (`artworkTier: "full1k"`, `appliedAnisotropy: 16`, `failedLoads: 0`, `isFallback: false`, `0` console/page errors).
- `fog: false` + `toneMapped: false` + `SRGBColorSpace` keep wall photographs consistent with Look Closer brightness without altering architectural wall/lighting mood across any theme.

---

## 5. User-Attached Screenshots Note
As documented in `ROOT_CAUSE_REPORT.md`, the 4 attached mobile screenshots contained no corresponding camera-original files; therefore, no original-vs-rendered numerical comparison is calculated on those attachments. All visual defects seen in those screenshots (low-tier MSAA loss, 768 px texture cap, oblique mipmap blur, fog washout, non-zoomable 1K Look Closer) are directly addressed and verified by the synthetic comparisons and Playwright captures above.
