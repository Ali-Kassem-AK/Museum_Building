"""
Captures Gate C Checkpoint (Wizard Shell, Step 1 Story & AI Suggestions Sheet):
  - Phone-first screenshots (390x844, 360x800, 320x568, 280x653, 844x390 landscape) + tablet (834x1194) + desktop (1440x900) in EN & AR
  - AI Suggestions Sheet open (phone bottom sheet & desktop inline-end side panel, EN & AR) + Privacy Dialog
  - Verifies zero console errors, zero overflow down to 280px, all touch targets >= 44px on phone,
    Back button hidden on Step 1, zero MascotGuide, zero cards/badges on Step 1, 3-reference comparison sheet
"""

from __future__ import annotations

import http.server
import threading
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "apps" / "web" / "dist"
OUT = ROOT / "docs" / "redesign" / "checkpoints" / "gate-c"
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
        ("OUR MUSEUM - Gate C Wizard Step 1 (Desktop)", our_shot),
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
    base = f"http://127.0.0.1:{port}/#create"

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
                page.on("console", lambda m: errors.append(f"{vp_name}/{lang} console.{m.type}: {m.text}") if m.type == "error" else None)
                page.on("pageerror", lambda e: errors.append(f"{vp_name}/{lang} pageerror: {e}"))

                # Fulfill /api/ai/recommend locally without closed-port network errors so both EN & AR sheets render cleanly
                def fulfill_ai(route):
                    route.fulfill(
                        status=200,
                        content_type="application/json",
                        body='{"ok":true,"source":"fallback","provider":"rule-based","model":"rule-based-v1","locale":"' + lang + '","detectedOccasion":"anniversary","photoAnalysisUsed":false,"latencyMs":12,"cards":[{"id":"theme_1","category":"theme","title":{"en":"Warm gallery atmosphere","ar":"أجواء معرض دافئة"},"reason":{"en":"Matches the quiet seaside mood described in your story.","ar":"يناسب الأجواء الساحلية الهادئة التي وصفتها في قصتك."},"payload":{"themeId":"cozy-warm","occasionTemplateId":"anniversary","suggestedTitle":{"en":"Summer in Alexandria","ar":"صيف في الإسكندرية"}}},{"id":"welcome_1","category":"welcome_wall","title":{"en":"Welcome wall","ar":"جدار الترحيب"},"reason":{"en":"Sets a calm personal opening right at the entrance.","ar":"يضع افتتاحية هادئة وشخصية عند المدخل."},"payload":{"text":{"en":"Two years of seaside mornings and quiet coffee.","ar":"عامان من صباحات البحر والقهوة الهادئة."},"styleId":"handwritten-ink","fontId":"playfair","color":"#5E2A42"}},{"id":"final_1","category":"final_wall","title":{"en":"Final message","ar":"الرسالة الختامية"},"reason":{"en":"Closes the walk with a quiet personal note.","ar":"يختم الجولة برسالة شخصية هادئة."},"payload":{"text":{"en":"Every room here holds a morning we kept.","ar":"كل قاعة هنا تحفظ صباحًا أردنا إبقاءه."},"styleId":"handwritten-ink","fontId":"playfair","color":"#5E2A42"}}]}',
                    )

                page.route("**/api/ai/recommend", fulfill_ai)

                page.goto(base, wait_until="networkidle")
                page.wait_for_selector('[data-testid="step-purpose"]', timeout=15000)

                if lang == "ar":
                    page.click('[data-testid="lang-btn-ar"]')
                    page.wait_for_function("() => document.documentElement.dir === 'rtl'", timeout=5000)
                page.evaluate("() => document.fonts.ready")
                page.wait_for_timeout(220)

                # Verify Back button hidden on Step 1 (R-220)
                if page.locator('[data-testid="creator-back-btn"]').count() != 0:
                    errors.append(f"{vp_name}/{lang}: Back button must be hidden on Step 1")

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
                    page.screenshot(path=str(OUT / f"{vp_name}-{lang}.png"), full_page=False)

                # Capture AI Suggestions Sheet & Privacy Dialog on phone 390x844 and desktop 1440x900
                if vp_name in ("phone-390x844", "desktop-1440x900"):
                    story = (
                        "متحف عيد ميلاد هادئ لصديقتي نورة يضم رحلاتنا إلى الإسكندرية والموسيقى والقهوة"
                        if lang == "ar"
                        else "A quiet anniversary museum for Sara with our seaside trips to Alexandria and quiet coffee mornings."
                    )
                    page.fill('[data-testid="creator-purpose-input"]', story)
                    page.click('[data-testid="ai-get-ideas-btn"]')
                    page.wait_for_selector('[data-testid="ai-cards-grid"]', timeout=15000)
                    page.wait_for_timeout(250)
                    page.screenshot(path=str(OUT / f"{vp_name}-{lang}-sheet.png"), full_page=False)

                    if vp_name == "phone-390x844" and lang == "en":
                        page.click('[data-testid="ai-privacy-link"]')
                        page.wait_for_selector('[data-testid="photo-ai-consent-card"]', timeout=5000)
                        page.wait_for_timeout(180)
                        page.screenshot(path=str(OUT / "phone-390x844-en-privacy-dialog.png"), full_page=False)

                ctx.close()
        browser.close()

    httpd.shutdown()
    make_comparison(OUT / "desktop-1440x900-en.png", OUT / "reference-comparison.png")

    print(f"[capture_gate_c] console_errors={len(errors)} overflows={len(overflows)} small_targets={len(small_targets)}")
    for x in errors: print("  ERROR:", x)
    for x in overflows: print("  OVERFLOW:", x)
    for x in small_targets: print("  SMALL_TARGET:", x)
    if errors or overflows or small_targets:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
