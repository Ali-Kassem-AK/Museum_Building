"""Capture three real design reference screenshots (museum/gallery, editorial, calm product app)
for Gate 0..G side-by-side visual comparisons (Section 2B.6)."""

from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs" / "redesign" / "references"
OUT.mkdir(parents=True, exist_ok=True)

REFS = [
    (
        "ref-01-gallery",
        [
            "https://www.fondationbeyeler.ch/en/",
            "https://www.diaart.org/",
            "https://www.moma.org/",
        ],
    ),
    (
        "ref-02-editorial",
        [
            "https://kinfolk.com/",
            "https://www.itsnicethat.com/",
            "https://ia.net/topics",
        ],
    ),
    (
        "ref-03-product",
        [
            "https://culturedcode.com/things/",
            "https://ia.net/writer",
            "https://linear.app/",
        ],
    ),
]


def main() -> None:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for name, urls in REFS:
            for url in urls:
                ctx = browser.new_context(
                    viewport={"width": 1440, "height": 900},
                    user_agent=(
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
                    ),
                )
                page = ctx.new_page()
                try:
                    resp = page.goto(url, wait_until="domcontentloaded", timeout=20000)
                    if resp and resp.status < 400:
                        page.wait_for_timeout(2500)
                        for txt in ("Confirm selection", "Accept", "Accept all", "Accept All", "OK", "Close", "Agree"):
                            btn = page.locator(f"button:has-text('{txt}')").first
                            try:
                                if btn.is_visible(timeout=500):
                                    btn.click(timeout=500)
                                    page.wait_for_timeout(600)
                                    break
                            except Exception:
                                pass
                        title = page.title()
                        if "just a moment" in title.lower() or "cloudflare" in title.lower():
                            print(f"[skip] {url} gated by challenge ({title})")
                            ctx.close()
                            continue
                        dest = OUT / f"{name}.png"
                        page.screenshot(path=str(dest), full_page=False)
                        (OUT / f"{name}.txt").write_text(f"{url}\n{title}\n", encoding="utf-8")
                        print(f"[ok] {name} <- {url} ({title})")
                        ctx.close()
                        break
                except Exception as exc:
                    print(f"[err] {url}: {exc}")
                ctx.close()
        browser.close()


if __name__ == "__main__":
    main()
