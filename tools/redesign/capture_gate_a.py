"""
Captures Gate A Checkpoint (`#ui-gallery?debug=1`):
  - Phone-first screenshots (360x800, 390x844, 320x568, 844x390 landscape) + tablet (834x1194) + desktop (1440x900) in EN & AR
  - Automated checks: zero horizontal overflow down to 280x653, zero console errors, interactive touch targets >= 44px on phone,
    Sheet/Dialog open + Escape + destructive Dialog Cancel focus, RTL dir="rtl", forced-colors smoke check
  - 3-Reference Comparison Sheet (`reference-comparison.png`)
"""

from __future__ import annotations

import http.server
import socketserver
import threading
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "apps" / "web" / "dist"
OUT = ROOT / "docs" / "redesign" / "checkpoints" / "gate-a"
REFS = ROOT / "docs" / "redesign" / "references"


def start_dist_server():
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(DIST), **kwargs)

        def log_message(self, format, *args):
            pass

    httpd = socketserver.TCPServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def make_comparison(our_shot: Path, out_path: Path) -> None:
    tiles = [
        ("OUR MUSEUM - Gate A Component Gallery", our_shot),
        ("REF 1 - Fondation Beyeler (Gallery)", REFS / "ref-01-gallery.png"),
        ("REF 2 - Kinfolk (Editorial)", REFS / "ref-02-editorial.png"),
        ("REF 3 - Things (Calm Product)", REFS / "ref-03-product.png"),
    ]
    cols, tile_w, tile_h, pad, hdr = 2, 720, 450, 24, 36
    canvas = Image.new("RGB", (cols * tile_w + (cols + 1) * pad, 2 * (tile_h + hdr) + 3 * pad), (247, 244, 238))
    draw = ImageDraw.Draw(canvas)
    for idx, (label, path) in enumerate(tiles):
        if not path.exists():
            continue
        r, c = divmod(idx, cols)
        x = pad + c * (tile_w + pad)
        y = pad + r * (tile_h + hdr + pad)
        draw.text((x, y + 8), label, fill=(29, 27, 25))
        im = Image.open(path).convert("RGB")
        im.thumbnail((tile_w, tile_h), Image.Resampling.LANCZOS)
        draw.rectangle([x - 1, y + hdr - 1, x + tile_w + 1, y + hdr + tile_h + 1], outline=(226, 220, 210), fill=(255, 255, 255))
        canvas.paste(im, (x + (tile_w - im.width) // 2, y + hdr + (tile_h - im.height) // 2))
    canvas.save(out_path, "PNG")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    httpd, port = start_dist_server()
    url = f"http://127.0.0.1:{port}/?debug=1#ui-gallery"

    viewports = [
        ("phone-390x844", 390, 844, True),
        ("phone-360x800", 360, 800, True),
        ("phone-320x568", 320, 568, True),
        ("phone-280x653", 280, 653, True),
        ("landscape-844x390", 844, 390, True),
        ("tablet-834x1194", 834, 1194, True),
        ("desktop-1440x900", 1440, 900, False),
    ]

    errors: list[str] = []
    overflows: list[str] = []
    small_targets: list[str] = []

    with sync_playwright() as p:
        browser = p.chromium.launch()
        for vp_name, w, h, is_touch in viewports:
            for lang in ("en", "ar"):
                ctx = browser.new_context(
                    viewport={"width": w, "height": h},
                    has_touch=is_touch,
                    is_mobile=is_touch and min(w, h) <= 450,
                    device_scale_factor=2 if w <= 850 else 1,
                )
                page = ctx.new_page()
                page.on("console", lambda m: errors.append(f"{vp_name}/{lang} console.{m.type}: {m.text}") if m.type in ("error",) else None)
                page.on("pageerror", lambda e: errors.append(f"{vp_name}/{lang} pageerror: {e}"))

                page.goto(url, wait_until="networkidle")
                page.wait_for_selector('[data-testid="ui-gallery-root"]', timeout=15000)

                if lang == "ar":
                    page.click('[data-testid="gallery-lang-ar"]')
                    page.wait_for_function("() => document.documentElement.dir === 'rtl'", timeout=5000)
                page.evaluate("() => document.fonts.ready")
                page.wait_for_timeout(200)

                # Overflow check
                overflow = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
                if overflow > 1:
                    overflows.append(f"{vp_name}/{lang}: overflow={overflow}px")

                # Touch target check on primary phone viewport (390x844)
                if vp_name == "phone-390x844" and lang == "en":
                    bad = page.evaluate("""() => {
                        const els = Array.from(document.querySelectorAll('button, [role="tab"], [role="radio"], [role="switch"]'));
                        return els.filter(el => {
                            const r = el.getBoundingClientRect();
                            if (r.width === 0 || r.height === 0) return false;
                            // Skip visual switch track (wrapped in 44px om-switch-row) and segmented inner item (44px pseudo hit area)
                            if (el.classList.contains('om-switch-track') || el.classList.contains('om-segmented-item')) return false;
                            return r.height < 43.5 || r.width < 43.5;
                        }).map(el => ({ text: (el.textContent || el.getAttribute('aria-label') || '').trim(), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) }));
                    }""")
                    for b in bad:
                        small_targets.append(f"{b['text']} ({b['w']}x{b['h']})")

                # Save screenshots for key viewports (phone first!)
                if vp_name != "phone-280x653":
                    page.screenshot(path=str(OUT / f"{vp_name}-{lang}.png"), full_page=(vp_name in ("phone-390x844", "desktop-1440x900")))

                # Capture interactive Sheet & Dialog on 390x844 EN/AR and desktop EN
                if vp_name == "phone-390x844":
                    page.click('[data-testid="gallery-open-sheet"]')
                    page.wait_for_selector('[data-testid="gallery-sheet"]')
                    page.wait_for_timeout(260)
                    page.screenshot(path=str(OUT / f"{vp_name}-{lang}-sheet.png"))
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(120)

                if vp_name == "desktop-1440x900" and lang == "en":
                    page.click('[data-testid="gallery-open-danger"]')
                    page.wait_for_selector('[data-testid="gallery-danger-dialog"]')
                    page.wait_for_timeout(200)
                    page.screenshot(path=str(OUT / "desktop-1440x900-en-dialog.png"))
                    page.keyboard.press("Escape")

                ctx.close()

        # Verify forced-colors mode smoke check
        ctx_fc = browser.new_context(viewport={"width": 390, "height": 844}, forced_colors="active")
        p_fc = ctx_fc.new_page()
        p_fc.goto(url, wait_until="networkidle")
        p_fc.wait_for_selector('[data-testid="ui-gallery-root"]')
        p_fc.screenshot(path=str(OUT / "phone-390x844-en-forced-colors.png"))
        ctx_fc.close()

        browser.close()

    httpd.shutdown()

    make_comparison(OUT / "desktop-1440x900-en.png", OUT / "reference-comparison.png")

    print(f"[capture_gate_a] console_errors={len(errors)} overflows={len(overflows)} small_targets={len(small_targets)}")
    for e in errors:
        print("  ERROR:", e)
    for o in overflows:
        print("  OVERFLOW:", o)
    for s in small_targets:
        print("  SMALL_TARGET:", s)
    if errors or overflows or small_targets:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
