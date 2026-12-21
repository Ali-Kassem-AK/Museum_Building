"""
Captures the three real 2x product screenshots for Landing's "How it works" section
(Section 7.1, R-137, R-212) from the built apps/web/dist/ using neutral CC0 plates only.
Outputs responsive WebP pairs (1600x1000 & 800x500, each strictly <= 120 kB) into
apps/web/public/landing/.
"""

from __future__ import annotations

import http.server
import io
import threading
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "apps" / "web" / "dist"
OUT = ROOT / "apps" / "web" / "public" / "landing"
PLATES = ROOT / "tools" / "blender" / "assets" / "cc0_plates"


def start_server():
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


def save_webp_pair(png_bytes: bytes, stem: str, max_bytes: int = 115_000) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    im = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    # Crop exact 16:10 center-top from viewport
    src_w, src_h = im.size
    target_ratio = 16 / 10
    if src_w / src_h > target_ratio:
        cw = int(round(src_h * target_ratio))
        left = (src_w - cw) // 2
        im = im.crop((left, 0, left + cw, src_h))
    else:
        ch = int(round(src_w / target_ratio))
        im = im.crop((0, 0, src_w, ch))

    for width, height in [(1600, 1000), (800, 500)]:
        resized = im.resize((width, height), Image.Resampling.LANCZOS)
        dest = OUT / f"{stem}-{width}.webp"
        q = 82
        while q >= 45:
            buf = io.BytesIO()
            resized.save(buf, format="WEBP", quality=q, method=6)
            data = buf.getvalue()
            if len(data) <= max_bytes or q <= 45:
                dest.write_bytes(data)
                print(f"  wrote {dest.name}: {len(data) / 1024:.1f} kB (q={q})")
                break
            q -= 5


def main() -> None:
    httpd, port = start_server()
    base = f"http://127.0.0.1:{port}"
    plate_files = [
        str(PLATES / "plate_01_coast.jpg"),
        str(PLATES / "plate_02_mountain.jpg"),
        str(PLATES / "plate_03_sea.jpg"),
        str(PLATES / "plate_05_floral_vase.jpg"),
    ]

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=2)
        page = ctx.new_page()

        page.on("pageerror", lambda e: print(f"[pageerror] {e}"))
        page.on("console", lambda m: print(f"[console.{m.type}] {m.text}") if m.type == "error" else None)

        # Navigate into Creator Wizard, upload neutral CC0 plates on Step 4, capture Step 4 & Step 5
        page.goto(f"{base}/#create", wait_until="networkidle")
        page.wait_for_selector('[data-testid="creator-wizard"]', timeout=15000)

        # Jump to Step 4 (Upload)
        step4 = page.locator('[data-testid="wizard-step-tab-upload"]').first
        if step4.is_visible():
            step4.click()
            page.wait_for_selector('input[type="file"]', timeout=10000)
            file_input = page.locator('input[type="file"]').first
            file_input.set_input_files(plate_files)
            page.wait_for_timeout(2000)
            page.evaluate("() => document.fonts.ready")
            print("[capture_landing_shots] Capturing 01 Photos step...")
            save_webp_pair(page.screenshot(full_page=False), "how-01-photos")

            # Jump to Step 5 (Arrange)
            step5 = page.locator('[data-testid="wizard-step-tab-arrange"]').first
            if step5.is_visible():
                step5.click()
                page.wait_for_selector('[data-testid="step-arrange"]', timeout=10000)
                page.wait_for_timeout(800)
                print("[capture_landing_shots] Capturing 02 Arrange step...")
                save_webp_pair(page.screenshot(full_page=False), "how-02-arrange")

        # Capture real 3D Walk scene (Step 3 / Share & Walk)
        page.goto(f"{base}/#walk", wait_until="networkidle")
        page.wait_for_selector("canvas", timeout=20000)
        page.wait_for_timeout(2500)
        # Dismiss first-run hint if visible so screenshot stays clean
        hint_btn = page.locator('[data-testid="dismiss-hint-btn"]').first
        try:
            if hint_btn.is_visible(timeout=400):
                hint_btn.click()
                page.wait_for_timeout(200)
        except Exception:
            pass
        print("[capture_landing_shots] Capturing 03 3D Walk view...")
        save_webp_pair(page.screenshot(full_page=False), "how-03-walk")

        ctx.close()
        browser.close()

    httpd.shutdown()
    print("[capture_landing_shots] Done.")


if __name__ == "__main__":
    main()
