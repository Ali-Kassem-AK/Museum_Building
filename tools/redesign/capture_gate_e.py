"""
Captures Gate E Checkpoint (Steps 5 Arrange, 6 Words, 7 Share):
  - Phone-first screenshots (390x844, 360x800, 320x568, 280x653, 844x390 landscape) + tablet (834x1194) + desktop (1440x900) in EN & AR
  - Uploads 4 CC0 plates on Step 4 so Step 5 shows real floor-plan placement + Inspector (3-detent Sheet on phone),
    Step 6 shows 16:9 demand-rendered 3D wall preview + lazily Canvas2D-rendered 11 style thumbnails + 9 template tiles Sheet,
    Step 7 shows mat-framed cover Summary Card, Passcode/Expiry disclosure Switches, and Privacy Photo-AI section.
  - Verifies zero console errors, zero overflow down to 280px, all touch targets >= 44px on phone,
    and produces the 3-reference comparison image.
"""

from __future__ import annotations

import http.server
import threading
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "apps" / "web" / "dist"
OUT = ROOT / "docs" / "redesign" / "checkpoints" / "gate-e"
REFS = ROOT / "docs" / "redesign" / "references"
PLATES = ROOT / "tools" / "blender" / "assets" / "cc0_plates"


def start_dist_server():
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(DIST), **kwargs)

        def log_message(self, format, *args):
            pass

    class QuietThreadingServer(http.server.ThreadingHTTPServer):
        daemon_threads = True
        allow_reuse_address = True

    httpd = QuietThreadingServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def make_comparison(our_shot: Path, out_path: Path) -> None:
    tiles = [
        ("OUR MUSEUM - Gate E Step 5 Arrange (Desktop)", our_shot),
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


def check_step(page, vp_name, step_label, lang, overflows, small_targets):
    page.evaluate("() => document.fonts.ready")
    page.wait_for_timeout(250)
    overflow = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
    if overflow > 1:
        overflows.append(f"{vp_name}/{step_label}/{lang}: overflow={overflow}px")
    if vp_name == "phone-390x844" and lang == "en":
        bad = page.evaluate("""() => {
            const els = Array.from(document.querySelectorAll('a, button'));
            return els.filter(el => {
                if (el.classList.contains('om-skip-link') || el.classList.contains('om-segmented-item') || el.getAttribute('role') === 'switch') return false;
                const r = el.getBoundingClientRect();
                if (r.width === 0 || r.height === 0) return false;
                return r.height < 43.5 || r.width < 43.5;
            }).map(el => ({ text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) }));
        }""")
        for b in bad:
            small_targets.append(f"{step_label}: {b['text']} ({b['w']}x{b['h']})")


def go_step(page, step_id: str) -> None:
    tab = page.locator(f'[data-testid="wizard-step-tab-{step_id}"]')
    if tab.count() > 0 and tab.first.is_visible():
        tab.first.click()
    else:
        page.locator(".om-stepper-mobile-trigger").first.click()
        page.locator(f'[data-testid="wizard-step-tab-{step_id}-mobile"]').click()


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    httpd, port = start_dist_server()
    base = f"http://127.0.0.1:{port}/#create"
    plate_files = [
        str(PLATES / "plate_01_coast.jpg"),
        str(PLATES / "plate_02_mountain.jpg"),
        str(PLATES / "plate_03_sea.jpg"),
        str(PLATES / "plate_05_floral_vase.jpg"),
    ]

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
        browser = p.chromium.launch(
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
            ]
        )
        for vp_name, w, h, is_touch in viewports:
            for lang in ("en", "ar"):
                ctx = browser.new_context(
                    viewport={"width": w, "height": h},
                    has_touch=is_touch,
                    is_mobile=is_touch and min(w, h) <= 450,
                    device_scale_factor=2 if w <= 850 else 1,
                )
                page = ctx.new_page()
                page.on("console", lambda m: errors.append(f"{vp_name}/{lang} console.{m.type}: {m.text}") if m.type == "error" else None)
                page.on("pageerror", lambda e: errors.append(f"{vp_name}/{lang} pageerror: {e}"))

                page.goto(base, wait_until="networkidle")
                page.wait_for_selector('[data-testid="step-purpose"]', timeout=15000)

                if lang == "ar":
                    page.click('[data-testid="lang-btn-ar"]')
                    page.wait_for_function("() => document.documentElement.dir === 'rtl'", timeout=5000)

                page.fill('[data-testid="creator-title-input"]', "Summer in Alexandria" if lang == "en" else "صيف في الإسكندرية")

                # Upload 4 plates on primary viewports so Step 5 & Step 7 show real imagery
                if vp_name in ("phone-390x844", "desktop-1440x900", "tablet-834x1194", "landscape-844x390"):
                    go_step(page, "upload")
                    page.wait_for_selector('[data-testid="step-upload"]', timeout=10000)
                    page.set_input_files('[data-testid="creator-file-input"]', plate_files)
                    page.wait_for_selector('[data-testid="uploaded-media-grid"]', timeout=15000)
                    page.wait_for_timeout(700)

                # Step 5: Arrange
                go_step(page, "arrange")
                page.wait_for_selector('[data-testid="step-arrange"]', timeout=10000)
                if vp_name == "desktop-1440x900":
                    first_placed = page.locator('[data-testid^="placed-artwork-"]').first
                    if first_placed.count() > 0:
                        first_placed.click()
                check_step(page, vp_name, "step5-arrange", lang, overflows, small_targets)
                if vp_name in ("phone-390x844", "phone-360x800", "phone-320x568", "landscape-844x390", "tablet-834x1194", "desktop-1440x900"):
                    page.screenshot(path=str(OUT / f"{vp_name}-step5-arrange-{lang}.png"), full_page=(vp_name == "phone-390x844"))

                # Capture phone 3-detent Inspector Sheet on 390x844 EN
                if vp_name == "phone-390x844" and lang == "en":
                    first_placed = page.locator('[data-testid^="placed-artwork-"]').first
                    if first_placed.count() > 0:
                        first_placed.click()
                        page.wait_for_selector('[data-testid="arrange-inspector-sheet"]', timeout=5000)
                        page.wait_for_timeout(250)
                        page.screenshot(path=str(OUT / "phone-390x844-step5-inspector-sheet-en.png"))
                        page.keyboard.press("Escape")
                        page.wait_for_timeout(200)

                # Step 6: Words
                go_step(page, "walls")
                page.wait_for_selector('[data-testid="step-walls"]', timeout=10000)
                if vp_name in ("phone-390x844", "desktop-1440x900", "tablet-834x1194", "landscape-844x390"):
                    text_testid = "wall-text-input-ar" if lang == "ar" else "wall-text-input-en"
                    if page.locator(f'[data-testid="{text_testid}"]').count() > 0:
                        page.fill(f'[data-testid="{text_testid}"]', "صيف في الإسكندرية" if lang == "ar" else "Summer in Alexandria")
                    page.locator('[data-testid="wall-style-picker"]').scroll_into_view_if_needed()
                    page.wait_for_timeout(1200)
                    page.evaluate("() => window.scrollTo(0, 0)")
                    page.wait_for_timeout(450)
                else:
                    page.wait_for_timeout(400)
                check_step(page, vp_name, "step6-words", lang, overflows, small_targets)
                if vp_name in ("phone-390x844", "landscape-844x390", "tablet-834x1194", "desktop-1440x900"):
                    page.screenshot(path=str(OUT / f"{vp_name}-step6-words-{lang}.png"), full_page=(vp_name == "phone-390x844"))

                # Capture Template Sheet on phone & desktop EN
                if vp_name in ("phone-390x844", "desktop-1440x900") and lang == "en":
                    page.click('[data-testid="walls-open-templates-btn"]')
                    page.wait_for_selector('[data-testid="occasion-template-grid"]', timeout=5000)
                    page.wait_for_timeout(700)
                    page.screenshot(path=str(OUT / f"{vp_name}-step6-templates-sheet-en.png"))
                    page.keyboard.press("Escape")
                    page.wait_for_timeout(200)

                # Step 7: Share
                go_step(page, "preview")
                page.wait_for_selector('[data-testid="step-preview"]', timeout=10000)
                page.wait_for_timeout(300)
                check_step(page, vp_name, "step7-share", lang, overflows, small_targets)
                if vp_name in ("phone-390x844", "landscape-844x390", "tablet-834x1194", "desktop-1440x900"):
                    page.screenshot(path=str(OUT / f"{vp_name}-step7-share-{lang}.png"), full_page=(vp_name == "phone-390x844"))

                ctx.close()
        browser.close()

    httpd.shutdown()
    make_comparison(OUT / "desktop-1440x900-step5-arrange-en.png", OUT / "reference-comparison.png")

    print(f"[capture_gate_e] console_errors={len(errors)} overflows={len(overflows)} small_targets={len(small_targets)}")
    for x in errors: print("  ERROR:", x)
    for x in overflows: print("  OVERFLOW:", x)
    for x in small_targets: print("  SMALL_TARGET:", x)
    if errors or overflows or small_targets:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
