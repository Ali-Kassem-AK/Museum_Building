"""Generate Phase 9 B14 proof sheets:
1. docs/phase9/themes/contact-sheet-phone.png  (all 15 themes, 3x5 phone grid)
2. docs/phase9/themes/silhouettes-15.png       (all 15 themes grayscale silhouette comparison)
Uses Pillow (or Blender's bundled Python/PIL). Zero external deps.
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

REPO_ROOT = Path(__file__).resolve().parents[1]
THEMES_DIR = REPO_ROOT / "docs" / "phase9" / "themes"

ORDER = [
    "grand-gallery", "greek-roman-marble", "renaissance-palazzo", "gothic-cathedral",
    "white-cube", "industrial-loft", "art-deco", "scandinavian-cozy",
    "egyptian-temple", "islamic-geometric-courtyard", "japanese-zen", "moroccan-riad",
    "ottoman-turkish-palace", "cherry-blossom-garden", "starry-night", "cozy-cottage",
]


def main() -> None:
    cols, rows = 4, 4
    cw, ch = 260, 560
    pad = 16
    hdr = 34
    sheet = Image.new("RGB", (cols * (cw + pad) + pad, rows * (ch + hdr + pad) + pad), (247, 244, 238))
    draw = ImageDraw.Draw(sheet)

    sw, sh = 320, 240
    sil_sheet = Image.new("L", (cols * (sw + pad) + pad, rows * (sh + hdr + pad) + pad), 240)
    sil_draw = ImageDraw.Draw(sil_sheet)

    missing = []
    for idx, tid in enumerate(ORDER):
        r, c = divmod(idx, cols)
        x = pad + c * (cw + pad)
        y = pad + r * (ch + hdr + pad)
        p_phone = THEMES_DIR / f"{tid}-phone-1.png"
        if not p_phone.exists():
            p_phone = THEMES_DIR / f"{tid}-phone.png"
        if p_phone.exists():
            im = Image.open(p_phone).convert("RGB").resize((cw, ch), Image.Resampling.LANCZOS)
            sheet.paste(im, (x, y + hdr))
        else:
            missing.append(tid)
        draw.text((x + 4, y + 8), f"{idx + 1:02d}. {tid}", fill=(29, 27, 25))

        sx = pad + c * (sw + pad)
        sy = pad + r * (sh + hdr + pad)
        p_desk = THEMES_DIR / f"{tid}-desktop.png"
        if p_desk.exists():
            im_d = Image.open(p_desk).convert("L").resize((sw, sh), Image.Resampling.LANCZOS)
            im_d = ImageOps.autocontrast(im_d, cutoff=2)
            sil_sheet.paste(im_d, (sx, sy + hdr))
        sil_draw.text((sx + 4, sy + 8), f"{idx + 1:02d}. {tid}", fill=20)

    out_phone = THEMES_DIR / "contact-sheet-phone.png"
    out_sil = THEMES_DIR / "silhouettes-16.png"
    sheet.save(out_phone)
    sil_sheet.save(out_sil)
    print(f"WROTE {out_phone} ({out_phone.stat().st_size}B)")
    print(f"WROTE {out_sil} ({out_sil.stat().st_size}B)")
    if missing:
        print("MISSING_PHONE_SHOTS:", missing)
        sys.exit(1)


if __name__ == "__main__":
    main()
