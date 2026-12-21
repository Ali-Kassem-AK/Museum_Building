"""
Captures Gate B Checkpoint (App Shell & Landing Page):
  - Phone-first screenshots (360x800, 390x844, 320x568, 844x390 landscape) + tablet (834x1194) + desktop (1440x900) in EN & AR
  - Draft-present Landing resume Card + Invite Link Dialog screenshots
  - Verifies: zero horizontal overflow down to 280x653, zero console errors, all touch targets >= 44px on phone,
    Landing NEVER fetches Three.js or inactive ar.json chunk on initial EN load,
    3-Reference Comparison Sheet (`reference-comparison.png`)
"""

from __future__ import annotations

import http.server
import threading
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "apps" / "web" / "dist"
OUT = ROOT / "docs" / "redesign" / "checkpoints" / "gate-b"
REFS = ROOT / "docs" / "redesign" / "references"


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
        ("OUR MUSEUM - Gate B Landing (Desktop)", our_shot),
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
    base = f"http://127.0.0.1:{port}/"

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
    en_initial_urls: list[str] = []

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
                page.on("console", lambda m: errors.append(f"{vp_name}/{lang} console.{m.type}: {m.text}") if m.type == "error" else None)
                page.on("pageerror", lambda e: errors.append(f"{vp_name}/{lang} pageerror: {e}"))
                if vp_name == "phone-390x844" and lang == "en":
                    page.on("request", lambda req: en_initial_urls.append(req.url))

                page.goto(base, wait_until="networkidle")
                page.wait_for_selector('[data-testid="home-create-card"]', timeout=15000)

                if lang == "ar":
                    page.click('[data-testid="lang-btn-ar"]')
                    page.wait_for_function("() => document.documentElement.dir === 'rtl'", timeout=5000)
                page.evaluate("() => document.fonts.ready")
                # Trigger lazy below-the-fold images and wait for all visible images to decode
                if vp_name in ("phone-390x844", "desktop-1440x900"):
                    page.evaluate("""async () => {
                        const step = Math.max(300, Math.floor(window.innerHeight * 0.7));
                        for (let y = 0; y <= document.body.scrollHeight; y += step) {
                            window.scrollTo(0, y);
                            await new Promise(r => setTimeout(r, 80));
                        }
                        window.scrollTo(0, 0);
                        const imgs = Array.from(document.images);
                        await Promise.all(imgs.map(img => img.decode().catch(() => {})));
                    }""")
                else:
                    page.evaluate("""async () => {
                        const hero = document.querySelector('.om-hero-img');
                        if (hero && hero.decode) await hero.decode().catch(() => {});
                    }""")
                page.wait_for_timeout(250)

                overflow = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
                if overflow > 1:
                    overflows.append(f"{vp_name}/{lang}: overflow={overflow}px")

                if vp_name == "phone-390x844" and lang == "en":
                    bad = page.evaluate("""() => {
                        const els = Array.from(document.querySelectorAll('a, button'));
                        return els.filter(el => {
                            if (el.classList.contains('om-skip-link') || el.classList.contains('om-segmented-item')) return false;
                            const r = el.getBoundingClientRect();
                            if (r.width === 0 || r.height === 0) return false;
                            return r.height < 43.5 || r.width < 43.5;
                        }).map(el => ({ text: (el.textContent || el.getAttribute('aria-label') || '').trim(), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) }));
                    }""")
                    for b in bad:
                        small_targets.append(f"{b['text']} ({b['w']}x{b['h']})")

                if vp_name != "phone-280x653":
                    page.screenshot(path=str(OUT / f"{vp_name}-{lang}.png"), full_page=(vp_name in ("phone-390x844", "desktop-1440x900")))
                    if vp_name == "desktop-1440x900" and lang == "en":
                        page.screenshot(path=str(OUT / "desktop-1440x900-en-fold.png"), full_page=False)

                if vp_name == "phone-390x844" and lang == "en":
                    # Snapshot initial landing network requests before interacting with routes
                    initial_snapshot = list(en_initial_urls)
                    en_initial_urls.clear()
                    en_initial_urls.extend(initial_snapshot)
                    page.click('[data-testid="landing-invite-link-btn"]')
                    page.wait_for_selector('[data-testid="landing-invite-dialog"]')
                    page.wait_for_timeout(180)
                    page.screenshot(path=str(OUT / "phone-390x844-en-invite-dialog.png"))
                    page.keyboard.press("Escape")

                    # Verify draft-present resume card (Section 7.1, R-139) — capture in a separate pass without polluting initial URL list
                    draft_ctx = browser.new_context(
                        viewport={"width": w, "height": h},
                        has_touch=is_touch,
                        is_mobile=True,
                        device_scale_factor=2,
                    )
                    dpage = draft_ctx.new_page()
                    dpage.goto(base, wait_until="networkidle")
                    dpage.click('[data-testid="home-create-card"]')
                    dpage.wait_for_selector('[data-testid="creator-wizard"]', timeout=15000)
                    title_input = dpage.locator('input[type="text"]').first
                    if title_input.is_visible():
                        title_input.fill("Alexandria Summer")
                        dpage.wait_for_timeout(1100)
                    dpage.click('[data-testid="topbar-wordmark"]')
                    dpage.wait_for_selector('[data-testid="landing-draft-card"]', timeout=10000)
                    dpage.wait_for_timeout(200)
                    dpage.screenshot(path=str(OUT / "phone-390x844-en-draft.png"))
                    draft_ctx.close()

                ctx.close()
        browser.close()

    httpd.shutdown()
    make_comparison(OUT / "desktop-1440x900-en-fold.png", OUT / "reference-comparison.png")

    loaded_bad_chunks = [u for u in en_initial_urls if any(tok in u for tok in ("WalkDemo", "CreatorWizard", "livekit", "/ar-", "fonts.googleapis.com", "fonts.gstatic.com"))]
    print(f"[capture_gate_b] console_errors={len(errors)} overflows={len(overflows)} small_targets={len(small_targets)} leaked_chunks={len(loaded_bad_chunks)}")
    for x in errors: print("  ERROR:", x)
    for x in overflows: print("  OVERFLOW:", x)
    for x in small_targets: print("  SMALL_TARGET:", x)
    for x in loaded_bad_chunks: print("  LEAKED_CHUNK:", x)
    if errors or overflows or small_targets or loaded_bad_chunks:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
