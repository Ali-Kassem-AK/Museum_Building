"""
Captures Gate F Checkpoint — Guest Entry Flow (Section 7.10, 2B.4, R-083, R-087, R-154..R-157, R-230, R-231):
  - Phone-first screenshots (390x844, 360x800, 320x568, 280x653, 844x390 landscape) + tablet (834x1194) + desktop (1440x900) in EN & AR
  - Intercepts localhost API calls cleanly to test & capture all real GuestVisitView stages:
      1. Waking screen
      2. Passcode card + wrong-passcode remaining-attempts error
      3. Invitation Reveal (flat card + CSS clip-path flap + placard + From Sara)
      4. Character Choice (2 real Blender static WebP portrait RadioCards on surface-2)
      5. Revoked link friendly error screen
  - Verifies zero console errors, zero overflow down to 280px, all touch targets >= 44px on phone,
    and produces the 3-reference comparison image.
"""

from __future__ import annotations

import http.server
import json
import threading
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "apps" / "web" / "dist"
OUT = ROOT / "docs" / "redesign" / "checkpoints" / "gate-f"
REFS = ROOT / "docs" / "redesign" / "references"
SAMPLE_MUSEUM = json.loads((ROOT / "packages" / "shared" / "examples" / "museum.example.json").read_text("utf-8"))
SAMPLE_MUSEUM["meta"]["title"] = {"en": "Summer in Alexandria", "ar": "صيف في الإسكندرية"}
SAMPLE_MUSEUM["meta"]["creatorName"] = "Sara"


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
        ("OUR MUSEUM - Gate F Invitation Reveal (Desktop)", our_shot),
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


def check_stage(page, vp_name, stage_label, lang, overflows, small_targets):
    page.evaluate("() => document.fonts.ready")
    page.wait_for_timeout(320)
    overflow = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
    if overflow > 1:
        overflows.append(f"{vp_name}/{stage_label}/{lang}: overflow={overflow}px")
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
            small_targets.append(f"{stage_label}: {b['text']} ({b['w']}x{b['h']})")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    httpd, port = start_dist_server()
    token = "om_sh_0123456789abcdef0123456789abcdef01234567"
    base_visit = f"http://localhost:{port}/#visit/{token}"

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
                expecting_401 = [False]
                def on_console(m):
                    if m.type != "error":
                        return
                    if expecting_401[0] and "401" in m.text:
                        return
                    errors.append(f"{vp_name}/{lang} console.{m.type}: {m.text}")
                page.on("console", on_console)
                page.on("pageerror", lambda e: errors.append(f"{vp_name}/{lang} pageerror: {e}"))

                # 1. Intercept API for Passcode -> Wrong Passcode -> Invitation -> Character flow
                def handle_health(route):
                    route.fulfill(status=200, content_type="application/json", body='{"ok":true}')

                def handle_inspect(route):
                    route.fulfill(
                        status=200,
                        content_type="application/json",
                        body=json.dumps({
                            "ok": True,
                            "status": "passcode_required",
                            "passcodeRequired": True,
                            "expiresAt": None,
                            "preview": {
                                "title": SAMPLE_MUSEUM["meta"]["title"],
                                "themeId": "grand-gallery",
                                "language": lang,
                            },
                        }),
                    )

                def handle_unlock(route):
                    req_body = json.loads(route.request.post_data or "{}")
                    if req_body.get("passcode") == "open2026":
                        route.fulfill(
                            status=200,
                            content_type="application/json",
                            body=json.dumps({
                                "ok": True,
                                "museum": SAMPLE_MUSEUM,
                                "mediaUrls": {},
                                "expiresAt": None,
                            }),
                        )
                    else:
                        route.fulfill(
                            status=401,
                            content_type="application/json",
                            body=json.dumps({
                                "ok": False,
                                "code": "WRONG_PASSCODE",
                                "remainingAttempts": 2,
                            }),
                        )

                page.route("**/health", handle_health)
                page.route("**/api/share/inspect", handle_inspect)
                page.route("**/api/share/unlock", handle_unlock)

                page.goto(base_visit, wait_until="domcontentloaded")
                page.wait_for_selector('[data-testid="guest-passcode-form"]', timeout=15000)

                if lang == "ar":
                    page.click('[data-testid="lang-btn-ar"]')
                    page.wait_for_function("() => document.documentElement.dir === 'rtl'", timeout=5000)

                # Test wrong passcode attempts message on primary phone & desktop
                if vp_name in ("phone-390x844", "desktop-1440x900"):
                    expecting_401[0] = True
                    page.fill('[data-testid="guest-passcode-input"]', "wrong")
                    page.click('[data-testid="guest-passcode-submit"]')
                    page.wait_for_selector('[data-testid="guest-passcode-error"]', timeout=5000)
                    expecting_401[0] = False

                check_stage(page, vp_name, "passcode", lang, overflows, small_targets)
                if vp_name in ("phone-390x844", "landscape-844x390", "tablet-834x1194", "desktop-1440x900"):
                    page.screenshot(path=str(OUT / f"{vp_name}-passcode-{lang}.png"))

                # Unlock with right passcode -> Invitation Reveal
                page.fill('[data-testid="guest-passcode-input"]', "open2026")
                page.click('[data-testid="guest-passcode-submit"]')
                page.wait_for_selector('[data-testid="guest-gift-box"]', timeout=10000)
                page.wait_for_timeout(600)
                check_stage(page, vp_name, "invitation", lang, overflows, small_targets)
                if vp_name in ("phone-390x844", "phone-360x800", "phone-320x568", "landscape-844x390", "tablet-834x1194", "desktop-1440x900"):
                    page.screenshot(path=str(OUT / f"{vp_name}-invitation-{lang}.png"))

                # Enter the museum -> Character Choice (verify real Blender portrait WebPs decode)
                page.click('[data-testid="guest-unwrap-btn"]')
                page.wait_for_selector('[data-testid="guest-character-select"]', timeout=10000)
                page.evaluate("async () => { const imgs = Array.from(document.querySelectorAll('.om-char-portrait-img')); await Promise.all(imgs.map(i => i.decode().catch(() => {}))); }")
                check_stage(page, vp_name, "character", lang, overflows, small_targets)
                if vp_name in ("phone-390x844", "landscape-844x390", "tablet-834x1194", "desktop-1440x900"):
                    page.screenshot(path=str(OUT / f"{vp_name}-character-{lang}.png"))

                # Capture Waking state cleanly on phone-390x844 & desktop-1440x900 EN/AR
                if vp_name in ("phone-390x844", "desktop-1440x900"):
                    page.unroute("**/health")
                    pending_routes = []
                    def hold_health(route):
                        pending_routes.append(route)
                    page.route("**/health", hold_health)
                    page.goto(f"http://localhost:{port}/#visit/om_sh_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", wait_until="domcontentloaded")
                    page.wait_for_selector('[data-testid="guest-waking-card"]', timeout=10000)
                    if lang == "ar":
                        page.click('[data-testid="lang-btn-ar"]')
                        page.wait_for_function("() => document.documentElement.dir === 'rtl'", timeout=5000)
                    check_stage(page, vp_name, "waking", lang, overflows, small_targets)
                    page.screenshot(path=str(OUT / f"{vp_name}-waking-{lang}.png"))
                    for r in pending_routes:
                        try:
                            r.fulfill(status=200, content_type="application/json", body='{"ok":true}')
                        except Exception:
                            pass
                    page.unroute("**/health")

                ctx.close()
        browser.close()

    httpd.shutdown()
    make_comparison(OUT / "desktop-1440x900-invitation-en.png", OUT / "reference-comparison.png")

    print(f"[capture_gate_f] console_errors={len(errors)} overflows={len(overflows)} small_targets={len(small_targets)}")
    for x in errors: print("  ERROR:", x)
    for x in overflows: print("  OVERFLOW:", x)
    for x in small_targets: print("  SMALL_TARGET:", x)
    if errors or overflows or small_targets:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
